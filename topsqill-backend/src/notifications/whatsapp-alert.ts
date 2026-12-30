/**
 * A WhatsApp message to the member from Topsqill's number: about a new enquiry
 * ("lead"), or a business's reply or message in a chat ("reply").
 * Only for members who switched it on, using a template Meta approved (outside
 * a chat WhatsApp allows nothing else). The other person's details and words are never in it.
 * Used by the worker and, for the settings page, the API.
 */
import type Redis from "ioredis";
import { env } from "../common/env";
import type { AlertPrefs } from "./alert-prefs";

/** The most a member gets in a day, of each kind, since each message costs money. */
export const WHATSAPP_PER_DAY = 20;

export type WhatsappKind = "lead" | "reply";
const templateFor = (k: WhatsappKind) => (k === "lead" ? env.WHATSAPP_LEAD_TEMPLATE : env.WHATSAPP_REPLY_TEMPLATE);
/** A lead once in ten minutes, so a double enquiry isn't sent twice; a chat once in half an hour. */
const WAIT: Record<WhatsappKind, number> = { lead: 600, reply: 1800 };

export function whatsappAlertsOn(kind: WhatsappKind = "lead") {
  return !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && templateFor(kind));
}

/** Which WhatsApp alert this is, if any. A business answering a requirement does it in a chat, so both are "reply". */
export function whatsappKind(n: { kind: string; target_type?: string | null }): WhatsappKind | null {
  if (n.kind === "lead") return "lead";
  return n.target_type === "conversation" && (n.kind === "message" || n.kind === "match") ? "reply" : null;
}

export type AlertRecipient = {
  id: string; user_id: string; kind: string; title: string; target_type?: string | null; target_id: string | null;
  name: string | null; phone: string | null; status: string; alert_prefs: AlertPrefs | null;
};

/** Template variables may not contain line breaks, tabs or runs of spaces. */
const param = (s: string) => ({ type: "text", text: s.replace(/\s+/g, " ").trim().slice(0, 120) || "-" });

export async function sendWhatsappAlert(n: AlertRecipient, redis: Redis) {
  const kind = whatsappKind(n);
  if (!kind || !whatsappAlertsOn(kind)) return { skipped: "not for whatsapp" };
  if (n.status !== "active" || !n.phone || !n.alert_prefs?.whatsapp?.[kind]) return { skipped: "not opted in" };
  if (!(await redis.set(`wa-alert:${n.user_id}:${n.target_id ?? n.id}`, "1", "EX", WAIT[kind], "NX"))) return { skipped: "throttled" };
  const day = `wa-alert:day:${kind}:${n.user_id}:${new Date().toISOString().slice(0, 10)}`;
  const count = await redis.incr(day);
  if (count === 1) await redis.expire(day, 86_400);
  if (count > WHATSAPP_PER_DAY) return { skipped: "daily limit" };

  const res = await fetch(`https://graph.facebook.com/v23.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to: n.phone.replace("+", ""), type: "template",
      template: { name: templateFor(kind), language: { code: "en" }, components: [{ type: "body", parameters: [param(n.name ?? "there"), param(n.title)] }] },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { sent: true };
}
