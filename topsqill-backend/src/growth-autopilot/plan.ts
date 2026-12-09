/**
 * The autopilot's decisions, kept pure so they can be tested: which strategy and concept to use,
 * how much to spend this time, and when a campaign has had a fair chance and should stop.
 */
export type Confidence = "low" | "medium" | "high";
const RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

/** The best-supported strategy not rejected and not already used for a campaign. */
export function pickStrategy<T extends { id: string; confidence?: string }>(items: T[], decisions: Record<string, string>, used: Set<string>): T | null {
  return [...items].filter((s) => decisions[s.id] !== "rejected" && !used.has(s.id))
    .sort((a, b) => (RANK[b.confidence ?? "low"] ?? 0) - (RANK[a.confidence ?? "low"] ?? 0))[0] ?? null;
}

/** The best-supported concept that has a headline and some text. */
export function pickConcept<T extends { confidence?: string; headlines?: string[]; primaryTexts?: string[] }>(concepts: T[]): T | null {
  return [...concepts].filter((c) => c.headlines?.some((h) => h?.trim()) && c.primaryTexts?.some((t) => t?.trim()))
    .sort((a, b) => (RANK[b.confidence ?? "low"] ?? 0) - (RANK[a.confidence ?? "low"] ?? 0))[0] ?? null;
}

/**
 * This campaign's budget: the monthly limit's share for its days, never past what's left of the
 * limit in the last 30 days, and never under Topsqill's minimums (₹300 a day, the minimum total).
 */
export function autopilotBudget(i: { monthlyInr: number; days: number; committedInr: number; minCampaignInr: number }): { budgetInr: number } | { wait: string } {
  const left = Math.max(0, i.monthlyInr - i.committedInr);
  const share = Math.round((i.monthlyInr * i.days) / 30);
  const budget = Math.min(left, share);
  const floor = Math.max(i.minCampaignInr, 300 * i.days);
  if (budget < floor) {
    return { wait: left < floor
      ? `₹${left.toLocaleString("en-IN")} of this month's ₹${i.monthlyInr.toLocaleString("en-IN")} limit is left, under the ₹${floor.toLocaleString("en-IN")} a ${i.days}-day campaign needs.`
      : `A ${i.days}-day campaign needs at least ₹${floor.toLocaleString("en-IN")}; raise the monthly limit.` };
  }
  return { budgetInr: budget };
}

/** A campaign that has run a week and spent 40%+ of its budget with no enquiry is ended early. */
export function endEarlyReason(i: { daysRunning: number; spendInr: number; budgetInr: number; leads: number }): string | null {
  if (i.daysRunning >= 7 && i.leads === 0 && i.budgetInr > 0 && i.spendInr >= i.budgetInr * 0.4) {
    return `It ran ${Math.floor(i.daysRunning)} days and spent ₹${Math.round(i.spendInr).toLocaleString("en-IN")} without one enquiry, so it was ended and the rest returned to the wallet. The next one tries a different angle.`;
  }
  return null;
}

/**
 * What to do with an ad Meta turned down: rewrite and resubmit it twice; after that, stop it if
 * other ads keep the campaign running, and either way tell the owner.
 */
export function rejectedAdStep(i: { attempts: number; activeOthers: number }): "rewrite" | "pause" | "tell" {
  if (i.attempts < 2) return "rewrite";
  return i.activeOthers > 0 ? "pause" : "tell";
}

/** A usable rewrite: a headline and text, within Meta's lengths, not the same as what was turned down. */
export function cleanRewrite(r: { headline?: string; primaryText?: string } | null, old: { headline: string; primaryText: string }) {
  const headline = String(r?.headline ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const primaryText = String(r?.primaryText ?? "").trim().slice(0, 500);
  if (!headline || !primaryText) return null;
  if (headline === old.headline.trim() && primaryText === old.primaryText.trim()) return null;
  return { headline, primaryText };
}

/**
 * The photos and videos for the next campaign, up to `max`. Each gets a mark: the AI's rating
 * (6 when not checked yet), +2 if never used in an ad (−1 per earlier use, up to −3), plus how it
 * did in past ads (±2). Ones rated unusable are left out unless nothing else is left. The gallery's
 * own order (then earlier campaigns') breaks ties. A video is always kept when there is one.
 */
export function pickAdMedia(i: {
  gallery: { id: string; kind: string }[]; previous: { id: string; kind: string }[]; uses: Record<string, number>; max?: number;
  rating?: Record<string, { score: number; unusable: boolean }>; perf?: Record<string, number>;
}) {
  const max = i.max ?? 6;
  const seen = new Set<string>();
  const pool = [...i.gallery, ...i.previous].filter((m) => (m.kind === "image" || m.kind === "video") && !seen.has(m.id) && seen.add(m.id));
  const usable = pool.filter((m) => !i.rating?.[m.id]?.unusable);
  const from = usable.length ? usable : pool;
  const mark = (id: string) => {
    const uses = i.uses[id] ?? 0;
    return (i.rating?.[id]?.score ?? 6) + (uses === 0 ? 2 : -Math.min(uses, 3)) + (i.perf?.[id] ?? 0);
  };
  const ranked = from.map((m, order) => ({ ...m, order, mark: mark(m.id) })).sort((a, b) => b.mark - a.mark || a.order - b.order);
  const pick = ranked.slice(0, max);
  if (!pick.some((m) => m.kind === "video")) {
    const v = ranked.find((m) => m.kind === "video");
    if (v) { if (pick.length >= max) pick[pick.length - 1] = v; else pick.push(v); }
  }
  return pick.map((m) => m.id);
}
