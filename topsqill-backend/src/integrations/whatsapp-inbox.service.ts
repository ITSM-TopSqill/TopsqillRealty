import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { DB, type Database } from "../db/db.module";
import { users, whatsappInbox } from "../db/schema";
import { CacheService } from "../redis/redis.module";
import { NotificationsService } from "../notifications/notifications.service";
import { newId } from "../common/ids";
import { env } from "../common/env";
import { GRAPH_VERSION } from "./graph-version";

const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
const DAY = 86_400_000;
const KEEP_DAYS = 180;
/** One person can't fill the inbox. */
const PER_DAY = 100;
const MAX_VIEW = 4e6;
/** File types an admin can open in the page. Anything else (HTML, SVG, documents) is only named. */
const VIEWABLE = /^(image\/(jpeg|png|webp)|audio\/(ogg|mpeg|mp4|aac|amr))/;

export type WaMessage = Record<string, any>;

/** What a WhatsApp message says, for the inbox. Null for things that aren't messages (reactions, system notices). */
export function describe(m: WaMessage): { kind: string; body: string | null; mediaId: string | null } | null {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 4000) : null);
  switch (m.type) {
    case "text": return text(m.text?.body) ? { kind: "text", body: text(m.text.body), mediaId: null } : null;
    case "image": case "video": case "audio": case "document": case "sticker": {
      const f = m[m.type] ?? {};
      return { kind: m.type, body: text(f.caption) ?? text(f.filename), mediaId: f.id ? String(f.id).slice(0, 80) : null };
    }
    case "location": {
      const l = m.location ?? {};
      return { kind: "location", body: [l.name, l.address, `${l.latitude}, ${l.longitude}`].filter(Boolean).join(" · ").slice(0, 500), mediaId: null };
    }
    case "contacts": return { kind: "contact", body: (m.contacts ?? []).map((c: any) => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" ")).join(", ").slice(0, 500) || null, mediaId: null };
    case "button": return { kind: "text", body: text(m.button?.text), mediaId: null };
    case "interactive": return { kind: "text", body: text(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title), mediaId: null };
    case "reaction": case "system": return null;
    default: return { kind: "other", body: null, mediaId: null };
  }
}

/**
 * People who write to Topsqill's WhatsApp number without a seller account: customers, ad
 * enquiries, buyers with a question. Saved so the team can read and answer them in Admin.
 */
@Injectable()
export class WhatsAppInboxService {
  private readonly log = new Logger(WhatsAppInboxService.name);
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly cache: CacheService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Saves an incoming message and alerts the admins (once per person per half hour). */
  async take(phone: string, m: WaMessage, name?: string | null) {
    const said = describe(m);
    if (!said) return false;
    const r = this.cache.redis;
    const day = `wa-inbox:in:${phone}:${new Date().toISOString().slice(0, 10)}`;
    const n = await r.incr(day).catch(() => 1);
    if (n === 1) await r.expire(day, 86_400).catch(() => {});
    if (n > PER_DAY) return false;
    const [row] = await this.db.insert(whatsappInbox).values({
      id: newId(), phone, name: name?.trim().slice(0, 120) || null, direction: "in", ...said, wamid: m.id ? String(m.id).slice(0, 200) : null,
    }).onConflictDoNothing().returning({ id: whatsappInbox.id });
    if (!row) return false;
    await this.alert(phone, name, said).catch((e) => this.log.warn(`inbox alert failed: ${(e as Error).message}`));
    await this.tidy();
    return true;
  }

  private async alert(phone: string, name: string | null | undefined, said: { kind: string; body: string | null }) {
    if ((await this.cache.redis.set(`wa-inbox:alerted:${phone}`, "1", "EX", 1800, "NX").catch(() => "OK")) !== "OK") return;
    const admins = await this.db.select({ id: users.id }).from(users).where(and(eq(users.isAdmin, true), eq(users.status, "active"))).limit(20);
    await this.notifications.createMany(admins.map((a) => ({
      userId: a.id, kind: "message" as const, title: `WhatsApp message from ${name?.trim() || phone}`,
      body: said.body ?? `Sent a ${said.kind === "other" ? "message" : said.kind}`, targetType: "whatsapp_inbox", targetId: "inbox",
    })));
  }

  private async tidy() {
    if ((await this.cache.redis.set("wa-inbox:tidied", "1", "EX", 86_400, "NX").catch(() => null)) !== "OK") return;
    await this.db.delete(whatsappInbox).where(lt(whatsappInbox.createdAt, new Date(Date.now() - KEEP_DAYS * DAY))).catch(() => {});
  }

  /** WhatsApp tells us later if a reply couldn't be delivered. */
  async statuses(list: WaMessage[]) {
    for (const s of list) {
      if (s.status !== "failed" || !s.id) continue;
      const why = s.errors?.[0];
      await this.db.update(whatsappInbox).set({ error: String(why?.error_data?.details ?? why?.title ?? "Not delivered").slice(0, 300) })
        .where(and(eq(whatsappInbox.wamid, String(s.id)), eq(whatsappInbox.direction, "out")));
    }
  }

  /** One row per person, newest first. `id` is their latest message, used to open the chat. */
  async chats() {
    const res = await this.db.execute(sql`
      select x.*, u.id as "memberId", u.name as "memberName", u.type as "memberType" from (
        select distinct on (m.phone) m.id, m.phone, m.direction, m.kind, m.body, to_json(m.created_at)#>>'{}' as "createdAt",
          (select n.name from whatsapp_inbox n where n.phone = m.phone and n.name is not null order by n.created_at desc limit 1) as name,
          (select count(*)::int from whatsapp_inbox c where c.phone = m.phone and c.direction = 'in' and c.read_at is null) as unread
        from whatsapp_inbox m order by m.phone, m.created_at desc
      ) x left join users u on u.phone = x.phone
      order by x."createdAt" desc limit 200`);
    return { items: Array.isArray(res) ? res : (res as { rows: unknown[] }).rows };
  }

  private async phoneOf(id: string) {
    const [row] = await this.db.select({ phone: whatsappInbox.phone }).from(whatsappInbox).where(eq(whatsappInbox.id, id)).limit(1);
    if (!row) throw new NotFoundException("That chat is not available.");
    return row.phone;
  }

  /** WhatsApp allows a normal reply only within 24 hours of the person's last message. */
  private async openUntil(phone: string) {
    const [last] = await this.db.select({ at: whatsappInbox.createdAt }).from(whatsappInbox)
      .where(and(eq(whatsappInbox.phone, phone), eq(whatsappInbox.direction, "in"), gt(whatsappInbox.createdAt, new Date(Date.now() - DAY))))
      .orderBy(desc(whatsappInbox.createdAt)).limit(1);
    return last ? new Date(last.at.getTime() + DAY) : null;
  }

  async chat(id: string) {
    const phone = await this.phoneOf(id);
    const rows = await this.db.select().from(whatsappInbox).where(eq(whatsappInbox.phone, phone)).orderBy(desc(whatsappInbox.createdAt)).limit(200);
    await this.db.update(whatsappInbox).set({ readAt: new Date() }).where(and(eq(whatsappInbox.phone, phone), eq(whatsappInbox.direction, "in"), isNull(whatsappInbox.readAt)));
    return {
      phone, name: rows.find((x) => x.name)?.name ?? null, canReplyUntil: await this.openUntil(phone),
      items: rows.reverse().map((x) => ({ id: x.id, direction: x.direction, kind: x.kind, body: x.body, hasFile: !!x.mediaId, error: x.error, createdAt: x.createdAt })),
    };
  }

  async reply(adminId: string, id: string, text: string) {
    const body = text.trim();
    if (!body) throw new BadRequestException("Write a reply first.");
    const phone = await this.phoneOf(id);
    if (!(await this.openUntil(phone))) throw new BadRequestException("It's been more than 24 hours since their last message, so WhatsApp won't deliver this. Call them, or wait for them to write again.");
    const res = await fetch(`${GRAPH}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: phone.replace("+", ""), type: "text", text: { body } }),
    }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string } } | null;
    const wamid = j?.messages?.[0]?.id;
    if (!wamid) {
      this.log.warn(`inbox reply failed: ${j?.error?.message ?? "no answer"}`);
      throw new BadRequestException("WhatsApp didn't accept that reply. Please try again.");
    }
    await this.db.insert(whatsappInbox).values({ id: newId(), phone, direction: "out", kind: "text", body, wamid, sentBy: adminId });
    // A person is answering now, so the automatic "thanks" stays quiet.
    await this.cache.redis.set(`wa-inbox:hello:${phone}`, "1", "EX", 43_200).catch(() => {});
    return this.chat(id);
  }

  /** A picture or voice message, fetched from WhatsApp when an admin opens it (WhatsApp keeps files for a limited time). */
  async file(id: string) {
    const [row] = await this.db.select({ mediaId: whatsappInbox.mediaId }).from(whatsappInbox).where(eq(whatsappInbox.id, id)).orderBy(asc(whatsappInbox.createdAt)).limit(1);
    if (!row?.mediaId) throw new NotFoundException("That file is not available.");
    const headers = { authorization: `Bearer ${env.WHATSAPP_TOKEN}` };
    const info = (await fetch(`${GRAPH}/${encodeURIComponent(row.mediaId)}`, { headers }).then((r) => r.json()).catch(() => null)) as { url?: string; mime_type?: string; file_size?: number } | null;
    if (!info?.url || !/(^|\.)(fbsbx\.com|facebook\.com|whatsapp\.net)$/.test(new URL(info.url).hostname)) throw new NotFoundException("WhatsApp no longer has that file.");
    const type = (info.mime_type ?? "").split(";")[0].trim();
    if (!VIEWABLE.test(type)) throw new BadRequestException("That kind of file can't be opened here.");
    if ((info.file_size ?? 0) > MAX_VIEW) throw new BadRequestException("That file is too large to open here.");
    const res = await fetch(info.url, { headers });
    if (!res.ok) throw new NotFoundException("WhatsApp no longer has that file.");
    return { type, body: Buffer.from(await res.arrayBuffer()) };
  }
}
