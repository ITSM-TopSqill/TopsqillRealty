/**
 * The ad page's form: the same questions the campaign's Facebook/Instagram form asks, so a lead from
 * Google or any other ad answers the same things. Name and mobile number are always asked.
 */
import { timelineQuestion } from "./meta";
import { isSellerAd } from "./runner";

export type AdField = { key: string; label: string; options?: string[] };

const EXTRA_LABELS: Record<string, string> = { CITY: "City", POST_CODE: "PIN code", WHATSAPP_NUMBER: "WhatsApp number", COMPANY_NAME: "Company name", JOB_TITLE: "Job title" };

export function adPageFields(c: Record<string, any>): AdField[] {
  const f = c.advanced?.form ?? {};
  const property = !c.business_id || String(c.industry_id ?? "").startsWith("real_estate_");
  const fields: AdField[] = [];
  if (f.askTimeline !== false) {
    const t = timelineQuestion({ property, seller: property && isSellerAd(c) });
    fields.push({ key: "timeline", label: t.label, options: t.options.map((o) => o.value) });
  }
  for (const x of (f.extraFields ?? []) as string[]) if (EXTRA_LABELS[x]) fields.push({ key: x.toLowerCase(), label: EXTRA_LABELS[x] });
  ((f.questions ?? []) as { label: string; options?: string[] }[]).forEach((q, i) => fields.push({ key: `q${i + 1}`, label: q.label, ...(q.options?.length ? { options: q.options } : {}) }));
  return fields;
}

/** Only what was asked, and only offered choices: the rest of what a visitor sends is dropped. */
export function adPageAnswers(fields: AdField[], sent: Record<string, unknown> | undefined) {
  const answers: Record<string, string> = {};
  for (const x of fields) {
    const v = typeof sent?.[x.key] === "string" ? (sent[x.key] as string).replace(/\s+/g, " ").trim().slice(0, 120) : "";
    if (v && (!x.options || x.options.includes(v))) answers[x.key] = v;
  }
  return answers;
}
