/**
 * Tips that keep an enquiry form short. Every extra thing to fill in loses some people before they
 * send it, typed answers most of all, so repeated or typed questions are pointed out.
 */
export type FormLike = { askTimeline?: boolean; extraFields?: string[]; questions?: { label: string; options?: string[] }[] };

export function formAdvice(f: FormLike): string[] {
  const out: string[] = [];
  const qs = (f.questions ?? []).filter((q) => q.label?.trim());
  const extras = f.extraFields ?? [];
  const timeline = f.askTimeline !== false;
  for (const q of qs) {
    const l = q.label.toLowerCase();
    const typed = !q.options?.length;
    if (/\b(location|city|area|where|locality)\b/.test(l)) {
      out.push(extras.includes("CITY") ? `"${q.label}" repeats the City field. Remove it.` : `"${q.label}": tick the City field instead. Facebook fills it in for them.`);
    } else if (/whats\s?app/.test(l)) {
      out.push(extras.includes("WHATSAPP_NUMBER") ? `"${q.label}" repeats the WhatsApp number field. Remove it.` : `"${q.label}": tick the WhatsApp number field instead.`);
    } else if (/\b(pin|pincode|postcode|post code|zip)\b/.test(l)) {
      out.push(`"${q.label}": tick the PIN code field instead. Facebook fills it in.`);
    } else if (timeline && /\b(when|planning|plan to|timeline|how soon)\b/.test(l)) {
      out.push(`"${q.label}" repeats "When they need it". Keep one of them.`);
    } else if (typed && /\b(budget|price|afford|spend)\b/.test(l)) {
      out.push(`Make "${q.label}" a choice (e.g. Under ₹50 L, ₹50 L–1 Cr, Over ₹1 Cr). Tapping is quicker than typing.`);
    } else if (typed) {
      out.push(`"${q.label}" makes people type. Add choices if you can; typed answers lose the most people.`);
    }
  }
  const total = 3 + (timeline ? 1 : 0) + extras.length + qs.length;
  if (total > 6) out.push(`The form asks ${total} things (name, phone and email included). Each one past 5 or 6 loses roughly 10–15% of people, so keep only what you'll use on the first call.`);
  return out;
}
