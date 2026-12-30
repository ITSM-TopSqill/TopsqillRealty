import { isSeller } from "../auth/roles";
import { Injectable, Inject, Logger, BadRequestException } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businesses, users } from "../db/schema";
import { BusinessListingBulkService } from "../business/listing-bulk.service";
import { isRealtyIndustry } from "../business/industries";
import { MediaService } from "../media/media.service";
import { CacheService } from "../redis/redis.module";
import { normalisePhone } from "../auth/phone";
import { WhatsAppInboxService } from "./whatsapp-inbox.service";
import { GRAPH_VERSION } from "./graph-version";
import { env } from "../common/env";

const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
const MAX_FILE = 100e6;
const PER_DAY = 300;
const DRAFTS_PER_DAY = 30;
/** How long photos wait for the message that describes them. */
const WAIT_SECONDS = 3600;
/** How long a "link my WhatsApp" code works. */
const LINK_SECONDS = 600;
/** The code is long and random on purpose: guessing one would attach a stranger's number to someone's account. */
const LINK_MESSAGE = /^\s*link\s+([A-F0-9]{12})\s*$/i;
const SMALL_TALK = /^(hi+|hello|hey|namaste|thanks?|thank you|ok(ay)?)\W*$/i;
const HOW_TO = "To list something on Topsqill: send its photos here, then one message with the name, price and a few details. I'll save it as a draft for you to check.";
const BUYER_HELP = "Hi! We have your message and our team will reply here. Your number is linked to a Topsqill buyer account. Want to sell? Press Become a seller in Settings → Account on topsqill.tech, then send your photos here.";
const HELLO = "Hi! Thanks for messaging Topsqill. We have your message and our team will reply here. To list your business or property yourself, sign in at topsqill.tech.";

/**
 * Topsqill's WhatsApp number. A member sends photos and videos from the number they
 * signed in with; each is added to their Topsqill media. A message of details after
 * them turns those files into a DRAFT listing on their business, which only they can
 * see until they publish it. Real estate businesses keep property listings with
 * fields of their own, so for them the files are only saved to their media.
 *
 * Senders who aren't members get a short reply on how to join.
 */
@Injectable()
export class MediaInboxService {
  private readonly log = new Logger("wa-inbox");

  constructor(
    @Inject(DB_READ) private readonly read: Database,
    private readonly mediaSvc: MediaService,
    private readonly cache: CacheService,
    private readonly listings: BusinessListingBulkService,
    @Inject(DB) private readonly db: Database,
    private readonly people: WhatsAppInboxService,
  ) {}

  get configured() { return !!env.WHATSAPP_TOKEN && !!env.WHATSAPP_PHONE_NUMBER_ID; }

  /** True when a webhook is for Topsqill's own number (rather than a member's business number). */
  isOurNumber(phoneNumberId: unknown) { return this.configured && String(phoneNumberId ?? "") === env.WHATSAPP_PHONE_NUMBER_ID; }

  /** The number members send to, as WhatsApp shows it (asked once a day). */
  async number(): Promise<string | null> {
    if (!this.configured) return null;
    const cached = await this.cache.redis.get("wa-inbox:number").catch(() => null);
    if (cached) return cached;
    try {
      const res = await fetch(`${GRAPH}/${env.WHATSAPP_PHONE_NUMBER_ID}?fields=display_phone_number`, { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
      const j = (await res.json()) as { display_phone_number?: string };
      if (!j.display_phone_number) return null;
      await this.cache.redis.set("wa-inbox:number", j.display_phone_number, "EX", 86_400).catch(() => {});
      return j.display_phone_number;
    } catch { return null; }
  }

  /** The number a member must send from (the one they signed in with). */
  async phoneOf(userId: string) {
    const [u] = await this.read.select({ phone: users.phone }).from(users).where(eq(users.id, userId)).limit(1);
    return u?.phone ?? null;
  }

  /**
   * For a member with no mobile number on their account: a one-time code to send from their
   * WhatsApp. The message arriving (signed by Meta) proves the number is theirs.
   */
  async linkCode(userId: string) {
    const number = await this.number();
    if (!number) throw new BadRequestException("WhatsApp isn't switched on for Topsqill yet.");
    if (await this.phoneOf(userId)) throw new BadRequestException("Your account already has a mobile number.");
    const code = randomBytes(6).toString("hex").toUpperCase();
    await this.cache.redis.set(`wa-link:${code}`, userId, "EX", LINK_SECONDS);
    const message = `LINK ${code}`;
    return { number, message, url: `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`, minutes: LINK_SECONDS / 60 };
  }

  private async link(from: string, code: string) {
    const key = `wa-link:${code.toUpperCase()}`;
    const userId = await this.cache.redis.get(key).catch(() => null);
    if (!userId) { await this.reply(from, "That code has expired. Get a new one in Settings → Account on topsqill.tech.", true); return; }
    const [taken] = await this.read.select({ id: users.id }).from(users).where(eq(users.phone, from)).limit(1);
    if (taken) {
      await this.reply(from, taken.id === userId ? "This number is already linked." : "This number already belongs to another Topsqill account. Sign in with it, or contact us at topsqill.tech/contact.", true);
      return;
    }
    // Only ever fills an empty number: a number already used for signing in is never replaced this way.
    const [done] = await this.db.update(users).set({ phone: from }).where(and(eq(users.id, userId), isNull(users.phone), eq(users.status, "active"))).returning({ name: users.name, type: users.type, isAdmin: users.isAdmin });
    await this.cache.redis.del(key).catch(() => {});
    if (done) await this.cache.invalidate(`profile:${userId}`).catch(() => {});
    await this.reply(from, done
      ? `✅ This number is now linked to the Topsqill account of ${done.name}. ${isSeller(done) ? "Send photos here, then a message with the details, to make a draft listing." : "You can now sign in with it too."} If that isn't you, tell us at topsqill.tech/contact.`
      : "That account couldn't be linked. Check Settings → Account on topsqill.tech.", true);
  }

  async receive(value: Record<string, any>) {
    if (value.statuses?.length) await this.people.statuses(value.statuses).catch(() => {});
    for (const m of value.messages ?? []) {
      const from = normalisePhone(String(m.from ?? ""));
      if (!from) continue;
      // WhatsApp sends a message again if we're slow to answer: handle each one once.
      if (m.id && (await this.cache.redis.set(`wa-inbox:msg:${m.id}`, "1", "EX", 86_400, "NX").catch(() => "OK")) !== "OK") continue;
      const link = m.type === "text" ? LINK_MESSAGE.exec(String(m.text?.body ?? "")) : null;
      if (link) { await this.link(from, link[1]); continue; }
      const [member] = await this.read.select({ id: users.id, type: users.type, isAdmin: users.isAdmin }).from(users).where(eq(users.phone, from)).limit(1);
      if (!member) {
        await this.person(from, m, value, HELLO);
        continue;
      }
      if (m.type === "text" && /^\s*stop\s*$/i.test(String(m.text?.body ?? ""))) { await this.stopAlerts(member.id, from); continue; }
      // Buyers have no listings to draft.
      if (!isSeller(member)) { await this.person(from, m, value, BUYER_HELP); continue; }
      if (m.type === "text") { await this.message(member.id, from, String(m.text?.body ?? "").trim()); continue; }
      const item = m.type === "image" ? m.image : m.type === "video" ? m.video
        : m.type === "document" && /^(image|video)\//.test(m.document?.mime_type ?? "") ? m.document : null;
      if (!item?.id) { await this.reply(from, HOW_TO); continue; }
      await this.file(member.id, from, item);
    }
    return { ok: true };
  }

  /** Someone who isn't a seller: their message goes to the team, with an automatic thanks at most twice a day. */
  private async person(from: string, m: Record<string, any>, value: Record<string, any>, hello: string) {
    const name = (value.contacts ?? []).find((c: any) => c?.wa_id === m.from)?.profile?.name;
    let saved = false;
    try { saved = await this.people.take(from, m, name); }
    catch (e) {
      // Let WhatsApp send it again rather than lose it.
      if (m.id) await this.cache.redis.del(`wa-inbox:msg:${m.id}`).catch(() => {});
      throw e;
    }
    if (!saved || /^\s*stop\s*$/i.test(String(m.text?.body ?? ""))) return;
    if ((await this.cache.redis.set(`wa-inbox:hello:${from}`, "1", "EX", 43_200, "NX").catch(() => null)) === "OK") await this.reply(from, hello, true);
  }

  /** "STOP" from a member's phone switches WhatsApp alerts off. */
  private async stopAlerts(userId: string, from: string) {
    await this.db.update(users).set({ alertPrefs: sql`jsonb_set(${users.alertPrefs}, '{whatsapp}', '{"lead": false, "reply": false}'::jsonb)` }).where(eq(users.id, userId));
    await this.reply(from, "WhatsApp alerts are off. You can switch them on again in Settings → Alerts on topsqill.tech.", true);
  }

  private async file(userId: string, from: string, item: { id: string; caption?: string }) {
    const r = this.cache.redis;
    const day = `wa-inbox:${userId}:${new Date().toISOString().slice(0, 10)}`;
    const n = await r.incr(day).catch(() => 0);
    if (n === 1) await r.expire(day, 86_400).catch(() => {});
    if (n > PER_DAY) { await this.reply(from, `You've sent ${PER_DAY} files today, the daily limit. Send the rest tomorrow, or upload them on the website.`); return; }
    const busy = `wa-inbox:busy:${userId}`;
    await r.incr(busy).catch(() => {});
    await r.expire(busy, 120).catch(() => {});
    try {
      const file = await this.download(String(item.id));
      const saved = await this.mediaSvc.storeOwn(userId, file.body, file.mime, "whatsapp");
      await this.keep(`wa-inbox:files:${userId}`, saved.mediaId);
      if (item.caption?.trim()) await this.keep(`wa-inbox:words:${userId}`, item.caption.trim().slice(0, 1000));
      if (saved.kind === "image" && (await r.llen(`wa-inbox:pics:${userId}`).catch(() => 0)) < 4) {
        const small = await this.thumbnail(file.body);
        if (small) await this.keep(`wa-inbox:pics:${userId}`, small.toString("base64"));
      }
      await this.reply(from, "✅ Got it. When you've sent all the photos, send one message with the name, price and details (or DONE), and I'll save a draft listing. The photos are also kept under From WhatsApp.");
    } catch (e) {
      this.log.warn(`couldn't save WhatsApp media from ${from.slice(0, 6)}…: ${(e as Error).message.slice(0, 160)}`);
      await this.reply(from, "Sorry, that file couldn't be saved. Please send a photo or an MP4 video under 100 MB.", true);
    } finally {
      await r.decr(busy).catch(() => {});
    }
  }

  private async keep(key: string, value: string) {
    await this.cache.redis.rpush(key, value).catch(() => {});
    await this.cache.redis.expire(key, WAIT_SECONDS).catch(() => {});
  }

  private async thumbnail(body: Buffer) {
    try {
      const sharp = (await import("sharp")).default;
      return await sharp(body).rotate().resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
    } catch { return null; }
  }

  /** A typed message: the details of the photos sent before it, or the answer to "which business?". */
  private async message(userId: string, from: string, text: string) {
    const r = this.cache.redis;
    const chooseKey = `wa-inbox:choose:${userId}`;
    const waiting = await r.get(chooseKey).catch(() => null);
    if (waiting && /^\d{1,2}$/.test(text)) {
      const { details, ids } = JSON.parse(waiting) as { details: string; ids: string[] };
      const businessId = ids[Number(text) - 1];
      if (!businessId) { await this.reply(from, `Reply with a number from 1 to ${ids.length}.`, true); return; }
      await r.del(chooseKey).catch(() => {});
      this.later(userId, from, businessId, details);
      return;
    }
    const sent = await r.llen(`wa-inbox:files:${userId}`).catch(() => 0);
    const stillArriving = Number(await r.get(`wa-inbox:busy:${userId}`).catch(() => 0)) > 0;
    if ((!sent && !stillArriving) || SMALL_TALK.test(text)) { await this.reply(from, HOW_TO, true); return; }
    const details = /^done\W*$/i.test(text) ? "" : text;
    const mine = await this.read.select({ id: businesses.id, name: businesses.name, industryId: businesses.industryId }).from(businesses)
      .where(and(eq(businesses.ownerId, userId), eq(businesses.status, "active"))).orderBy(asc(businesses.createdAt)).limit(30);
    const eligible = mine.filter((b) => !isRealtyIndustry(b.industryId)).slice(0, 9);
    if (!eligible.length) {
      await this.reply(from, mine.length
        ? "Your photos are saved. For a property, open New listing on topsqill.tech and pick them under From WhatsApp."
        : "Your photos are saved. Add your business at topsqill.tech/my-business, then send your message again.", true);
      return;
    }
    if (eligible.length > 1) {
      await r.set(chooseKey, JSON.stringify({ details, ids: eligible.map((b) => b.id) }), "EX", WAIT_SECONDS).catch(() => {});
      await this.reply(from, `Which business is this for? Reply with the number.\n${eligible.map((b, i) => `${i + 1}. ${b.name}`).join("\n")}`, true);
      return;
    }
    this.later(userId, from, eligible[0].id, details);
  }

  /** Writing the draft takes a while, so it happens after WhatsApp has had its answer. */
  private later(userId: string, from: string, businessId: string, details: string) {
    void this.draft(userId, from, businessId, details).catch(async (e) => {
      this.log.warn(`couldn't draft a listing from WhatsApp: ${(e as Error).message.slice(0, 200)}`);
      await this.reply(from, "Sorry, I couldn't make the draft. Your photos are saved: send your message again to retry.", true);
    });
  }

  async draft(userId: string, from: string, businessId: string, details: string) {
    const r = this.cache.redis;
    // Photos sent just before the message may still be coming in.
    for (let i = 0; i < 20 && Number(await r.get(`wa-inbox:busy:${userId}`).catch(() => 0)) > 0; i++) await new Promise((ok) => setTimeout(ok, 1000));
    const keys = ["files", "words", "pics"].map((k) => `wa-inbox:${k}:${userId}`);
    const [files, words, pics] = await Promise.all(keys.map((k) => r.lrange(k, 0, -1)));
    if (!files.length) return;
    const day = `wa-inbox:drafts:${userId}:${new Date().toISOString().slice(0, 10)}`;
    const n = await r.incr(day).catch(() => 0);
    if (n === 1) await r.expire(day, 86_400).catch(() => {});
    if (n > DRAFTS_PER_DAY) { await this.reply(from, "That's today's limit for drafts from WhatsApp. Add the rest on the website.", true); return; }
    const row = await this.listings.draftFromChat(userId, businessId, [...words, details].filter(Boolean).join("\n"), files, pics.map((p) => Buffer.from(p, "base64")));
    await r.del(...keys).catch(() => {});
    const todo = row.issues.length ? `\nBefore publishing: ${row.issues.slice(0, 3).join("; ")}.` : "";
    await this.reply(from, `📝 Draft saved: ${row.name}${todo}\nCheck and publish it here: ${env.WEB_URL.replace(/\/$/, "")}/my-business/${businessId}?tab=listings`, true);
  }

  /** WhatsApp gives a media id; its short-lived link needs our token to download. */
  private async download(id: string) {
    const meta = await fetch(`${GRAPH}/${id}`, { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
    const info = (await meta.json()) as { url?: string; mime_type?: string; file_size?: number };
    if (!info.url) throw new Error("no media link");
    if ((info.file_size ?? 0) > MAX_FILE) throw new Error("too large");
    const host = new URL(info.url).hostname;
    if (!/(^|\.)(fbsbx\.com|facebook\.com|whatsapp\.net)$/.test(host)) throw new Error(`unexpected media host ${host}`);
    const res = await fetch(info.url, { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
    if (!res.ok) throw new Error(`download failed (${res.status})`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_FILE) throw new Error("too large");
    return { body, mime: info.mime_type ?? res.headers.get("content-type") ?? "" };
  }

  /** A text reply (allowed: they've just messaged us). At most one every 2 minutes per sender, unless it's an error. */
  private async reply(to: string, text: string, always = false) {
    if (!always) {
      const first = await this.cache.redis.set(`wa-inbox:ack:${to}`, "1", "EX", 120, "NX").catch(() => "OK");
      if (first !== "OK") return;
    }
    await fetch(`${GRAPH}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: to.replace("+", ""), type: "text", text: { body: text } }),
    }).catch((e) => this.log.warn(`reply failed: ${(e as Error).message}`));
  }
}
