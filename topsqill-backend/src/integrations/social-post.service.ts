import { Injectable, Inject, Logger, BadRequestException, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { DB_READ, type Database } from "../db/db.module";
import { media } from "../db/schema";
import { CacheService } from "../redis/redis.module";
import { InstagramService } from "./instagram.service";
import { FacebookService } from "./facebook.service";
import { YouTubeService, type YouTubePost } from "./youtube.service";

export const SOCIAL_TARGETS = ["facebook", "instagram", "youtube"] as const;
export type SocialTarget = (typeof SOCIAL_TARGETS)[number];
export type PostFile = { kind: "image" | "video"; url: string };
export type PostResult = { target: SocialTarget; ok: boolean; error?: string; url?: string; note?: string };
export type PostJob = { done: boolean; results: PostResult[] };

let pollMs = 5000;
export function setSocialPollMs(ms: number) { pollMs = ms; }

async function graph<T = { id: string }>(url: string, params?: Record<string, string>): Promise<T> {
  const res = await fetch(url, params ? { method: "POST", body: new URLSearchParams(params) } : undefined);
  const j = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; error_user_msg?: string } };
  if (!res.ok || j.error) throw new Error(j.error?.error_user_msg || j.error?.message || `refused (${res.status})`);
  return j;
}

/** One video, one photo, or several photos as a single Facebook Page post. */
export async function postToFacebook(p: { graph: string; pageId: string; token: string }, files: PostFile[], caption: string) {
  const base = `${p.graph}/${p.pageId}`;
  const video = files.find((f) => f.kind === "video");
  if (video) {
    if (files.length > 1) throw new Error("Facebook takes one video on its own, or photos only.");
    await graph(`${base}/videos`, { file_url: video.url, description: caption, access_token: p.token });
    return;
  }
  if (files.length === 1) { await graph(`${base}/photos`, { url: files[0].url, caption, access_token: p.token }); return; }
  const attached: Record<string, string> = {};
  for (const [i, f] of files.entries()) {
    const photo = await graph(`${base}/photos`, { url: f.url, published: "false", access_token: p.token });
    attached[`attached_media[${i}]`] = JSON.stringify({ media_fbid: photo.id });
  }
  await graph(`${base}/feed`, { message: caption, ...attached, access_token: p.token });
}

/** A photo, a reel, or a carousel. Instagram processes each file before it can be published. */
export async function postToInstagram(p: { graph: string; igUserId: string; token: string }, files: PostFile[], caption: string) {
  const make = async (params: Record<string, string>) => {
    const c = await graph(`${p.graph}/${p.igUserId}/media`, { ...params, access_token: p.token });
    for (let i = 0; i < 60; i++) {
      const s = await graph<{ status_code?: string; status?: string }>(`${p.graph}/${c.id}?fields=status_code,status&access_token=${encodeURIComponent(p.token)}`);
      if (s.status_code === "FINISHED") return c.id;
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(s.status || "Instagram couldn't process that file.");
      await new Promise((r) => setTimeout(r, pollMs));
    }
    throw new Error("Instagram is still processing the video. Check your profile in a few minutes before posting again.");
  };
  const source = (f: PostFile, child: boolean): Record<string, string> =>
    f.kind === "image" ? { image_url: f.url } : { video_url: f.url, media_type: child ? "VIDEO" : "REELS" };
  let creation: string;
  if (files.length === 1) creation = await make({ ...source(files[0], false), caption });
  else {
    const children: string[] = [];
    for (const f of files) children.push(await make({ ...source(f, true), is_carousel_item: "true" }));
    creation = await make({ media_type: "CAROUSEL", children: children.join(","), caption });
  }
  await graph(`${p.graph}/${p.igUserId}/media_publish`, { creation_id: creation, access_token: p.token });
}

/**
 * Publishes the member's own photos and videos to their own Facebook Page, Instagram and YouTube channel.
 * Videos take a while, so the work runs after the request returns and the page asks how it went.
 */
@Injectable()
export class SocialPostService {
  private readonly log = new Logger("social-post");

  constructor(
    @Inject(DB_READ) private readonly read: Database,
    private readonly cache: CacheService,
    private readonly ig: InstagramService,
    private readonly fb: FacebookService,
    private readonly yt: YouTubeService,
  ) {}

  private key(userId: string, id: string) { return `social:job:${userId}:${id}`; }

  /** Only the member's own, finished, non-private files, in the order picked. */
  private async files(userId: string, ids: string[]): Promise<PostFile[]> {
    const wanted = [...new Set(ids)].slice(0, 10);
    const rows = await this.read.select({ id: media.id, ownerId: media.ownerId, kind: media.kind, status: media.status, groupName: media.groupName, variants: media.variants })
      .from(media).where(inArray(media.id, wanted));
    let base = "";
    const full = async (path: string) => path.startsWith("http") ? path : `${(base ||= (await import("../media/storage")).publicBase())}/${path}`;
    return Promise.all(wanted.map(async (id) => {
      const m = rows.find((x) => x.id === id && x.ownerId === userId && x.status === "ready" && x.groupName !== "private");
      const v = (m?.variants ?? {}) as Record<string, string>;
      const path = m?.kind === "video" ? v.mp4 : m?.kind === "image" ? v.full_jpeg ?? v.large_jpeg ?? v.card_jpeg ?? v.thumb_jpeg : undefined;
      if (!m || !path) throw new BadRequestException("One of those files isn't yours or isn't ready yet.");
      return { kind: m.kind as "image" | "video", url: await full(path) };
    }));
  }

  async start(userId: string, input: { mediaIds: string[]; caption?: string; targets: SocialTarget[]; youtube?: YouTubePost }) {
    const files = await this.files(userId, input.mediaIds);
    const targets = [...new Set(input.targets)].filter((t) => SOCIAL_TARGETS.includes(t));
    if (!targets.length) throw new BadRequestException("Choose where to post.");
    const youtube = input.youtube && { ...input.youtube, title: input.youtube.title.trim() };
    if (targets.includes("youtube")) {
      if (files.length !== 1 || files[0].kind !== "video") throw new BadRequestException("YouTube takes one video on its own.");
      if (!youtube?.title) throw new BadRequestException("Give the YouTube video a title.");
    }
    // One post at a time, so a double press never posts twice.
    const lock = `social:busy:${userId}`;
    if (!(await this.cache.redis.set(lock, "1", "EX", 900, "NX"))) throw new BadRequestException("Your last post is still going out. Wait for it to finish.");
    const id = randomUUID();
    const job: PostJob = { done: false, results: [] };
    const save = () => this.cache.redis.set(this.key(userId, id), JSON.stringify(job), "EX", 3600);
    await save();
    const caption = (input.caption ?? "").trim();
    void (async () => {
      try {
        for (const target of targets) {
          try {
            if (target === "youtube") {
              job.results.push({ target, ok: true, ...(await this.yt.post(userId, input.mediaIds[0], youtube!, caption)) });
              await save();
              continue;
            }
            if (target === "facebook") await postToFacebook(await this.fb.publisher(userId), files, caption);
            else await postToInstagram(await this.ig.publisher(userId), files, caption);
            job.results.push({ target, ok: true });
          } catch (e) {
            const error = (e as Error).message.slice(0, 250);
            this.log.warn(`${target} post for ${userId}: ${error}`);
            job.results.push({ target, ok: false, error });
          }
          await save();
        }
      } finally {
        job.done = true;
        await save().catch(() => {});
        await this.cache.redis.del(lock).catch(() => {});
      }
    })().catch((e) => this.log.warn(`post ${id}: ${(e as Error).message}`));
    return { id };
  }

  async job(userId: string, id: string): Promise<PostJob> {
    const raw = await this.cache.redis.get(this.key(userId, id));
    if (!raw) throw new NotFoundException("That post's progress is no longer available. Check your Page and profile.");
    return JSON.parse(raw) as PostJob;
  }
}
