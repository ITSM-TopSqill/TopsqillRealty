/**
 * Advice the autopilot can't (or shouldn't) act on by itself, worked out from the campaign's own
 * numbers and the market: lead quality, best hours and days, lookalikes, warm audiences, rivals'
 * new ads and busy seasons. Each piece shows once per campaign on the campaign page.
 */
export type AdviceInput = {
  now: Date;
  leads: number;
  qualified: number;
  formIntent: boolean;
  hours: { value: string; leads: number }[];
  days: { day: string; leads: number }[];          // YYYY-MM-DD in India
  impressions: number;
  launchedAt: Date | null;
  hasDropoffAudience: boolean;
  hasLeadForm: boolean;
  competitorNew7: number;
  competitorPrev7: number;
  property: boolean;
};
export type Advice = { kind: string; note: string };

/** Busy seasons with fixed dates every year (month-day, India). Moving festivals are left out on purpose. */
export const SEASONS: { key: string; from: string; to: string; note: string }[] = [
  { key: "year_end", from: "12-18", to: "12-31", note: "Year-end holidays: families have time for site visits and decisions." },
  { key: "sankranti", from: "01-08", to: "01-15", note: "Makar Sankranti and Pongal week: a traditional time to start big purchases." },
  { key: "fy_end", from: "03-10", to: "03-31", note: "Financial-year end: buyers book before 31 March for tax benefits on home loans and investments." },
];

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function seasonNow(now: Date) {
  const md = new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(5, 10);
  return SEASONS.find((s) => md >= s.from && md <= s.to) ?? null;
}

export function adviceFor(i: AdviceInput): Advice[] {
  const out: Advice[] = [];
  if (i.leads >= 10 && i.qualified / i.leads < 0.3 && !i.formIntent) {
    out.push({ kind: "advice_quality", note: `Only ${i.qualified} of ${i.leads} leads look serious. For the next campaign, pick the "Higher intent" form: fewer leads, but more who mean it.` });
  }
  const hourLeads = i.hours.reduce((a, h) => a + h.leads, 0);
  if (hourLeads >= 10) {
    const top = [...i.hours].sort((a, b) => b.leads - a.leads).slice(0, 4);
    const share = top.reduce((a, h) => a + h.leads, 0) / hourLeads;
    if (share >= 0.5) out.push({ kind: "advice_hours", note: `${Math.round(share * 100)}% of leads came at ${top.map((h) => h.value).join(", ")}. For the next campaign, choose a total budget with a time schedule around these hours.` });
  }
  const dayLeads = i.days.reduce((a, d) => a + d.leads, 0);
  if (dayLeads >= 10) {
    const by = new Map<number, number>();
    for (const d of i.days) { const w = new Date(`${d.day}T12:00:00+05:30`).getDay(); by.set(w, (by.get(w) ?? 0) + d.leads); }
    const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const share = top.reduce((a, [, n]) => a + n, 0) / dayLeads;
    if (share >= 0.6) out.push({ kind: "advice_days", note: `${Math.round(share * 100)}% of leads came on ${top.map(([w]) => WEEKDAY[w]).join(", ")}. Schedule the next campaign to spend more on those days.` });
  }
  if (i.leads >= 100) {
    out.push({ kind: "advice_lookalike", note: `This campaign has ${i.leads} leads: enough for a lookalike. Under "Your own audiences", build a list from them and add "People like them" to the next campaign.` });
  }
  const ranDays = i.launchedAt ? (i.now.getTime() - i.launchedAt.getTime()) / 86_400_000 : 0;
  if (i.hasLeadForm && !i.hasDropoffAudience && i.impressions >= 3000 && ranDays >= 3) {
    out.push({ kind: "advice_warm", note: `Many people opened the form without sending it. Use "Re-target people who opened the form" on this page to show them a follow-up in your next campaign.` });
  }
  if (i.competitorNew7 >= 5 && i.competitorNew7 >= 1.5 * Math.max(i.competitorPrev7, 1)) {
    out.push({ kind: "advice_competitors", note: `Rivals you watch started ${i.competitorNew7} new ads this week (${i.competitorPrev7} the week before). Expect higher costs; a fresh text version or offer helps you stand out.` });
  }
  const season = seasonNow(i.now);
  if (season) out.push({ kind: `advice_season_${season.key}_${i.now.getUTCFullYear()}`, note: `${season.note} Adding money now usually brings leads at a good price.` });
  return out;
}
