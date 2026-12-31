import { Injectable, Inject, BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { media, youtubeAccounts } from "../db/schema";
import { SecretsService } from "./secrets.service";
import { CacheService } from "../redis/redis.module";
import { youtubeChannel, youtubeOAuth, youtubeUpload, youtubeVideoState, type YouTubeOAuth } from "../ads/youtube-upload";
import { env } from "../common/env";

const UPLOAD = "https://www.googleapis.com/auth/youtube.upload";
const READ = "https://www.googleapis.com/auth/youtube.readonly";

export const YOUTUBE_PRIVACY = ["public", "unlisted", "private"] as const;
export type YouTubePost = { title: string; privacy: (typeof YOUTUBE_PRIVACY)[number]; madeForKids: boolean };

/**
 * The member's own YouTube channel, through Google's sign-in. They connect once, then post their
 * videos to it. Separate from Topsqill's own channel, which only holds videos for YouTube ads.
 */
@Injectable()
export class YouTubeService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DB_READ) private readonly read: Database,
    private readonly secrets: SecretsService,
    private readonly cache: CacheService,
  ) {}

  private get redirectUri() { return `${env.WEB_URL.replace(/\/$/, "")}/api/youtube/callback`; }

  /** The Google app members sign in through: its own pair, or (YOUTUBE_CONNECT=1) the one Topsqill's channel uses. */
  private async app(): Promise<{ client_id: string; client_secret: string } | null> {
    if (env.YOUTUBE_CLIENT_ID && env.YOUTUBE_CLIENT_SECRET) return { client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET };
    return env.YOUTUBE_CONNECT === "1" ? youtubeOAuth() : null;
  }

  async status(userId: string) {
    if (!(await this.app())) return { configured: false, connected: false, channelName: null, canPost: false };
    const [row] = await this.read.select({ name: youtubeAccounts.channelName, canPost: youtubeAccounts.canPost }).from(youtubeAccounts).where(eq(youtubeAccounts.ownerId, userId)).limit(1);
    return { configured: true, connected: !!row, channelName: row?.name ?? null, canPost: !!row?.canPost };
  }

  /** Google's sign-in page. The state ties the answer to this member for 10 minutes. */
  async authorizeUrl(userId: string) {
    const app = await this.app();
    if (!app) throw new ServiceUnavailableException("YouTube isn't set up on Topsqill yet.");
    const state = randomBytes(18).toString("base64url");
    await this.cache.redis.set(`ytstate:${state}`, userId, "EX", 600);
    const q = new URLSearchParams({
      client_id: app.client_id, redirect_uri: this.redirectUri, response_type: "code", scope: `${UPLOAD} ${READ}`, state,
      // Offline + consent: Google only hands over a lasting key when it asks the member again.
      access_type: "offline", prompt: "consent select_account",
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` };
  }

  /** Google sent the member back with a code: swap it for a lasting key, then read the channel's name. */
  async connect(userId: string, code: string, state: string) {
    const owner = await this.cache.redis.get(`ytstate:${state}`).catch(() => null);
    if (!owner || owner !== userId) throw new BadRequestException("That YouTube sign-in expired. Please try connecting again.");
    await this.cache.redis.del(`ytstate:${state}`).catch(() => {});
    const app = await this.app();
    if (!app) throw new ServiceUnavailableException("YouTube isn't set up on Topsqill yet.");
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id: app.client_id, client_secret: app.client_secret, redirect_uri: this.redirectUri, code }),
    });
    const t = (await res.json().catch(() => ({}))) as { refresh_token?: string; scope?: string; error?: string; error_description?: string };
    if (!res.ok || !t.refresh_token) throw new BadRequestException(`YouTube didn't connect: ${t.error_description ?? t.error ?? "no sign-in key"}.`);
    // Google lets people untick each permission; without both there is nothing to post with.
    const granted = (t.scope ?? "").split(" ");
    if (!granted.includes(UPLOAD) || !granted.includes(READ)) {
      await this.revoke(t.refresh_token);
      throw new BadRequestException("Topsqill needs both YouTube permissions to post for you. Connect again and tick both boxes.");
    }
    let channel: { id: string; title: string };
    try { channel = await youtubeChannel({ client_id: app.client_id, client_secret: app.client_secret, refresh_token: t.refresh_token }); }
    catch (e) {
      await this.revoke(t.refresh_token);
      throw new BadRequestException(/no YouTube channel/.test((e as Error).message) ? "That Google account has no YouTube channel. Create one on YouTube first, then connect it here." : `YouTube didn't connect: ${(e as Error).message}.`);
    }
    const secretRef = await this.secrets.put(`yt-${userId}`, t.refresh_token);
    const row = { channelId: channel.id, channelName: channel.title.slice(0, 120), secretRef, canPost: true, updatedAt: new Date() };
    await this.db.insert(youtubeAccounts).values({ ownerId: userId, ...row }).onConflictDoUpdate({ target: youtubeAccounts.ownerId, set: row });
    return { connected: true, channelName: row.channelName };
  }

  /** Takes Topsqill's access away at Google too, then forgets the channel. */
  async disconnect(userId: string) {
    const [row] = await this.db.select({ secretRef: youtubeAccounts.secretRef }).from(youtubeAccounts).where(eq(youtubeAccounts.ownerId, userId)).limit(1);
    if (row) {
      const token = await this.secrets.get(row.secretRef);
      if (token) await this.revoke(token);
    }
    await this.forget(userId, row?.secretRef);
    return { connected: false };
  }

  private async forget(userId: string, secretRef?: string) {
    if (secretRef) await this.secrets.remove(secretRef).catch(() => {});
    await this.db.delete(youtubeAccounts).where(eq(youtubeAccounts.ownerId, userId));
  }

  private async revoke(token: string) {
    await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
  }

  /** Puts one of the member's own videos on their channel. */
  async post(userId: string, mediaId: string, p: YouTubePost, description: string): Promise<{ url: string; note?: string }> {
    const app = await this.app();
    const [row] = await this.db.select().from(youtubeAccounts).where(eq(youtubeAccounts.ownerId, userId)).limit(1);
    if (!app || !row?.canPost) throw new Error("Connect your YouTube channel first.");
    const refresh = await this.secrets.get(row.secretRef);
    if (!refresh) throw new Error("Your YouTube connection was lost. Please connect again.");
    const [m] = await this.read.select({ path: media.objectPath, mime: media.mimeType }).from(media)
      .where(and(eq(media.id, mediaId), eq(media.ownerId, userId), eq(media.kind, "video"), eq(media.status, "ready"))).limit(1);
    if (!m) throw new Error("That video isn't yours or isn't ready yet.");
    const o: YouTubeOAuth = { client_id: app.client_id, client_secret: app.client_secret, refresh_token: refresh };
    const { readUpload } = await import("../media/storage");   // loaded on use: it reads storage settings at import
    let id: string;
    try {
      id = await youtubeUpload(o, { body: await readUpload(m.path), mimeType: m.mime || "video/mp4", title: p.title, description, privacy: p.privacy, madeForKids: p.madeForKids });
    } catch (e) {
      // The member removed Topsqill in their Google account, or the key ran out: don't keep a dead connection.
      if (/sign-in failed: .*(expired|revoked|invalid_grant)/i.test((e as Error).message)) {
        await this.forget(userId, row.secretRef);
        throw new Error("YouTube no longer accepts this connection. Connect your channel again.");
      }
      throw e;
    }
    // Google locks uploads as private until it has approved Topsqill's app: say so rather than "Posted".
    const st = p.privacy === "private" ? null : await youtubeVideoState(o, id).catch(() => null);
    return { url: `https://youtu.be/${id}`, ...(st?.privacy === "private" ? { note: "YouTube has kept this video private for now." } : {}) };
  }
}
