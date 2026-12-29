/**
 * Topsqill's autopilot for running Facebook/Instagram campaigns.
 *
 * - Keeps Meta in line with Topsqill: a budget or end date changed on Meta is put back (always on).
 * - Underspend rescue (when the member turns on auto-optimise): when Meta spends less than half the
 *   budget for two full days, reach is widened one safe step at a time.
 * - Learning protection: at most one change every 3 days, and none while Meta is still learning
 *   unless it has been stuck for 5 days.
 *
 * Every change is logged with its reason (campaign_optimizations) and shown on the campaign page.
 */
import { randomUUID } from "node:crypto";
import type { Q } from "./db";
import { metaAdsetNow, metaPatchAdset, metaUpdateAdset, metaSetStatus, metaSetBudget, metaRenameAd, metaName, type MetaCtx } from "./meta";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const CHANGE_GAP_MS = 3 * DAY;        // learning protection
export const LEARNING_STUCK_MS = 5 * DAY;    // still "learning" this long after a change: act anyway
export const DRIFT_EVERY_MS = HOUR;

export type Step = { kind: string; note: string; body: Record<string, unknown>; advanced?: Record<string, unknown>; radiusKm?: number };

export type RescueInput = {
  now: number;
  lastChangeAt: number;             // launch, or the last change the autopilot made
  learning?: string;                // Meta's learning_stage_info.status
  adsActive: boolean;               // every ad approved and delivering (not in review or rejected)
  dailyTargetPaise: number;         // what should spend per day
  lastDaysSpendPaise: number[];     // the last full days' spend, most recent first
  targeting: Record<string, any>;
  bidStrategy?: string;
  bidAmount?: number;
  housing: boolean;
  ownAudience: boolean;             // shown only to the member's own audience: never widened
};

const rupees = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;

/** Why nothing should change yet, or null when a change is allowed. */
export function waitReason(i: Pick<RescueInput, "now" | "lastChangeAt" | "learning">) {
  const since = i.now - i.lastChangeAt;
  if (since < CHANGE_GAP_MS) return "too soon after the last change";
  if (i.learning === "LEARNING" && since < LEARNING_STUCK_MS) return "Meta is still learning";
  return null;
}

/** The next safe step to get Meta spending the budget, or null when none is needed or possible. */
export function nextRescueStep(i: RescueInput): Step | null {
  if (!i.adsActive || i.ownAudience || waitReason(i)) return null;
  const days = i.lastDaysSpendPaise.slice(0, 2);
  if (days.length < 2 || i.dailyTargetPaise <= 0) return null;
  const avg = days.reduce((a, b) => a + b, 0) / days.length;
  if (avg >= i.dailyTargetPaise * 0.5) return null;
  const why = `Meta spent only ${rupees(avg)} a day of ${rupees(i.dailyTargetPaise)} over the last 2 days`;
  const t = JSON.parse(JSON.stringify(i.targeting ?? {})) as Record<string, any>;

  // 1. A cost cap that's too tight is the usual reason Meta holds back.
  if (i.bidStrategy === "COST_CAP" && i.bidAmount) {
    const bid = Math.round(i.bidAmount * 1.25);
    return { kind: "raise_cost_cap", note: `${why}, so the cost cap went up 25% (${rupees(i.bidAmount)} → ${rupees(bid)} per result).`,
      body: { bid_amount: bid }, advanced: { costCapInr: Math.round(bid / 100) } };
  }
  // 2. Let Meta find more people: the member's ages and interests become suggestions.
  if (!i.housing && Number(t.targeting_automation?.advantage_audience ?? 1) === 0) {
    const lo = Number(t.age_min ?? 18), hi = Number(t.age_max ?? 65);
    t.targeting_automation = { advantage_audience: 1 };
    delete t.genders;
    if (lo > 25 || hi < 65) { t.age_range = [lo, hi]; t.age_min = Math.min(lo, 25); delete t.age_max; }
    return { kind: "advantage_audience", note: `${why}, so Meta may now reach beyond the chosen ages and interests (they stay a starting point).`,
      body: { targeting: t }, advanced: { advantageAudience: true, genders: undefined } };
  }
  // 3. Drop interests.
  if (Array.isArray(t.flexible_spec) && t.flexible_spec.length) {
    delete t.flexible_spec;
    return { kind: "drop_interests", note: `${why}, so the interests were removed and Meta finds interested people itself.`,
      body: { targeting: t }, advanced: { interests: undefined } };
  }
  // 4. Every placement.
  if (t.facebook_positions || t.instagram_positions) {
    for (const k of ["facebook_positions", "instagram_positions", "messenger_positions", "audience_network_positions", "device_platforms"]) delete t[k];
    t.publisher_platforms = ["facebook", "instagram", ...(t.whatsapp_positions ? ["whatsapp"] : [])];
    return { kind: "auto_placements", note: `${why}, so the ads can now appear in every Facebook and Instagram placement.`,
      body: { targeting: t }, advanced: { placements: "automatic" } };
  }
  // 5. A wider area (Meta's limit is 80 km).
  const geo = t.geo_locations ?? {};
  const spots = [...(geo.custom_locations ?? []), ...(geo.cities ?? [])] as { radius?: number }[];
  const widest = Math.max(0, ...spots.map((x) => Number(x.radius) || 0));
  if (spots.length && widest < 80) {
    const km = Math.min(80, Math.round(widest * 1.5));
    for (const x of spots) x.radius = Math.min(80, Math.max(Number(x.radius) || 0, km));
    return { kind: "wider_area", note: `${why}, so the area grew from ${widest} km to ${km} km.`, body: { targeting: t }, radiusKm: km };
  }
  return null;
}

export type VersionStat = { n: number; impressions: number; clicks: number; leads: number; spendPaise: number; paused: boolean };

/**
 * The text version to pause, once every running one has had a fair run (1,000+ views): by cost per
 * lead when there are enough leads to compare, otherwise by how often people tap. One always keeps running.
 */
export function versionToPause(vs: VersionStat[]): { n: number; note: string } | null {
  const live = vs.filter((v) => !v.paused);
  if (live.length < 2 || live.some((v) => v.impressions < 1000)) return null;
  const leads = live.reduce((a, v) => a + v.leads, 0);
  if (leads >= 6) {
    const cpl = (v: VersionStat) => (v.leads ? v.spendPaise / v.leads : Infinity);
    const best = live.reduce((a, b) => (cpl(b) < cpl(a) ? b : a));
    const worst = live.reduce((a, b) => (cpl(b) > cpl(a) ? b : a));
    if (worst.n !== best.n && cpl(worst) > cpl(best) * 1.5) {
      return { n: worst.n, note: `Paused text version ${worst.n}: its leads cost ${Number.isFinite(cpl(worst)) ? rupees(cpl(worst)) : "more (none yet)"} each against ${rupees(cpl(best))} for version ${best.n}, so the budget goes to the better one.` };
    }
    return null;
  }
  const ctr = (v: VersionStat) => v.clicks / Math.max(v.impressions, 1);
  const best = live.reduce((a, b) => (ctr(b) > ctr(a) ? b : a));
  const worst = live.reduce((a, b) => (ctr(b) < ctr(a) ? b : a));
  if (worst.n !== best.n && ctr(worst) < ctr(best) * 0.6) {
    return { n: worst.n, note: `Paused text version ${worst.n}: ${(ctr(worst) * 100).toFixed(1)}% of people tapped it against ${(ctr(best) * 100).toFixed(1)}% for version ${best.n}.` };
  }
  return null;
}

export type BudgetInput = {
  dailyPaise: number;
  targetCplPaise: number;               // the forecast's cost per lead
  lastDays: { spendPaise: number; leads: number }[];   // full days, most recent first
  remainingPaise: number;               // approved money not yet spent (before Topsqill's fee)
  remainingDays: number;
};
export const FLOOR_DAILY = 30000;       // ₹300 a day, the same minimum as at submission

/**
 * Scale a winner (+20% a day, Meta's safe step) as far as the approved money allows; trim a loser
 * (-20%, never under ₹300 a day). When a winner can't grow inside the budget, suggest adding money.
 */
export function budgetMove(i: BudgetInput): { kind: "scale_up" | "scale_down" | "suggest_topup"; dailyPaise?: number; note: string } | null {
  if (!i.targetCplPaise || i.dailyPaise <= 0) return null;
  const d3 = i.lastDays.slice(0, 3);
  const d2 = i.lastDays.slice(0, 2);
  const sum = (xs: { spendPaise: number; leads: number }[]) => xs.reduce((a, x) => ({ spend: a.spend + x.spendPaise, leads: a.leads + x.leads }), { spend: 0, leads: 0 });

  if (d2.length === 2 && d2.every((x) => x.spendPaise >= i.dailyPaise * 0.5)) {
    const t = sum(d2);
    const cpl = t.leads ? t.spend / t.leads : Infinity;
    if (cpl > i.targetCplPaise * 2) {
      const next = Math.max(FLOOR_DAILY, Math.round(i.dailyPaise * 0.8));
      if (next < i.dailyPaise) {
        return { kind: "scale_down", dailyPaise: next, note: `Leads cost ${Number.isFinite(cpl) ? rupees(cpl) : "too much (none in 2 days)"} against the ${rupees(i.targetCplPaise)} expected, so the budget went down 20% (${rupees(i.dailyPaise)} → ${rupees(next)} a day). What isn't spent goes back to the wallet.` };
      }
      return null;
    }
  }
  if (d3.length === 3 && d3.every((x) => x.spendPaise >= i.dailyPaise * 0.8)) {
    const t = sum(d3);
    if (t.leads >= 3 && t.spend / t.leads < i.targetCplPaise) {
      const cpl = t.spend / t.leads;
      const cap = i.remainingDays > 0 ? Math.floor(i.remainingPaise / i.remainingDays) : 0;
      const next = Math.min(Math.round(i.dailyPaise * 1.2), cap);
      if (next > i.dailyPaise * 1.05) {
        return { kind: "scale_up", dailyPaise: next, note: `Leads cost ${rupees(cpl)}, under the ${rupees(i.targetCplPaise)} expected, so the budget went up to ${rupees(next)} a day, within the budget you approved.` };
      }
      return { kind: "suggest_topup", note: `Leads cost ${rupees(cpl)}, under the ${rupees(i.targetCplPaise)} expected, and the approved budget is fully in use. Adding money would bring about ${Math.max(1, Math.round((i.dailyPaise * 0.2 * Math.max(i.remainingDays, 1)) / cpl))} more leads.` };
    }
  }
  return null;
}

/**
 * Whether the ad has gone stale: the same people have seen it over 3 times, or the share who tap it
 * fell by 30% from its first days. Returns the reason, or null.
 */
export function staleReason(i: { impressions: number; reach: number; days: { impressions: number; clicks: number }[] /* oldest first */ }): string | null {
  if (i.reach > 0 && i.impressions >= 3000 && i.impressions / i.reach > 3) return `the same people have seen it ${(i.impressions / i.reach).toFixed(1)} times on average`;
  if (i.days.length >= 6) {
    const w = (xs: { impressions: number; clicks: number }[]) => { const t = xs.reduce((a, x) => ({ im: a.im + x.impressions, cl: a.cl + x.clicks }), { im: 0, cl: 0 }); return t.im >= 1000 ? t.cl / t.im : null; };
    const first = w(i.days.slice(0, 3)), last = w(i.days.slice(-3));
    if (first && last != null && last < first * 0.7) return `taps fell from ${(first * 100).toFixed(1)}% to ${(last * 100).toFixed(1)}% of views`;
  }
  return null;
}

/** After 20 leads, when recent leads cost much more than usual, cap the cost at 1.2x the usual. */
export function costCapStep(i: { leads: number; spendPaise: number; last3: { spendPaise: number; leads: number }[]; bidStrategy?: string; objective: string }) {
  if (i.objective === "awareness" || i.bidStrategy === "COST_CAP" || i.leads < 20) return null;
  const t = i.last3.reduce((a, x) => ({ s: a.s + x.spendPaise, l: a.l + x.leads }), { s: 0, l: 0 });
  if (i.last3.length < 3 || t.l < 3) return null;
  const avg = i.spendPaise / i.leads, recent = t.s / t.l;
  if (recent <= avg * 1.3) return null;
  const bid = Math.round(avg * 1.2);
  return { bidPaise: bid, note: `Recent leads cost ${rupees(recent)} against ${rupees(avg)} on average, so a cost cap of ${rupees(bid)} per lead now keeps Meta from overpaying.` };
}

const AGE_BUCKETS: [string, number, number][] = [["18-24", 18, 24], ["25-34", 25, 34], ["35-44", 35, 44], ["45-54", 45, 54], ["55-64", 55, 64], ["65+", 65, 65]];

/**
 * Stops showing to the youngest or oldest age group when it has spent at least twice a lead's
 * expected cost without bringing one, while the others bring leads. Only when the ages are a firm
 * limit (Meta isn't finding more people) and housing rules don't fix the ages.
 */
export function deadAgeStep(i: { ages: { value: string; spendPaise: number; leads: number }[]; targetCplPaise: number; targeting: Record<string, any>; housing: boolean }): Step | null {
  const t = JSON.parse(JSON.stringify(i.targeting ?? {})) as Record<string, any>;
  if (i.housing || Number(t.targeting_automation?.advantage_audience ?? 1) !== 0 || t.age_range) return null;
  const lo = Number(t.age_min ?? 18), hi = Number(t.age_max ?? 65);
  const inRange = AGE_BUCKETS.filter(([, a, b]) => b >= lo && a <= hi);
  if (inRange.length < 2) return null;
  const stat = (k: string) => i.ages.find((x) => x.value === k) ?? { value: k, spendPaise: 0, leads: 0 };
  const totalLeads = i.ages.reduce((a, x) => a + x.leads, 0);
  if (totalLeads < 5) return null;
  const limit = Math.max(i.targetCplPaise, totalLeads ? i.ages.reduce((a, x) => a + x.spendPaise, 0) / totalLeads : 0) * 2;
  const dead = (k: string) => { const x = stat(k); return x.leads === 0 && x.spendPaise >= limit; };
  const [yk] = inRange[0], [ok] = inRange[inRange.length - 1];
  if (dead(yk)) {
    t.age_min = inRange[1][1];
    return { kind: "drop_age_group", note: `People aged ${yk} took ${rupees(stat(yk).spendPaise)} and sent no enquiry, so the ads now start at ${t.age_min}.`, body: { targeting: t }, advanced: { ageMin: t.age_min } };
  }
  if (dead(ok)) {
    const prev = inRange[inRange.length - 2];
    t.age_max = prev[2];
    return { kind: "drop_age_group", note: `People aged ${ok} took ${rupees(stat(ok).spendPaise)} and sent no enquiry, so the ads now stop at ${t.age_max}.`, body: { targeting: t }, advanced: { ageMax: t.age_max } };
  }
  return null;
}

export type DriftInput = { lifetime: boolean; wantDailyPaise: number; wantEndsAt: Date | null; meta: { daily_budget?: string | number; end_time?: string } };

/** What to put back on Meta (in Topsqill's units), or null when Meta matches. */
export function budgetDrift(i: DriftInput) {
  const fix: { dailyBudgetPaise?: number; endsAt?: Date } = {};
  const notes: string[] = [];
  if (!i.lifetime && i.wantDailyPaise > 0) {
    const want = Math.max(Math.round(i.wantDailyPaise), 10000);
    const have = Number(i.meta.daily_budget) || 0;
    if (have && Math.abs(have - want) > Math.max(100, want * 0.01)) { fix.dailyBudgetPaise = want; notes.push(`budget per day ${rupees(have)} → ${rupees(want)}`); }
  }
  if (i.wantEndsAt) {
    const have = i.meta.end_time ? new Date(i.meta.end_time).getTime() : 0;
    if (!have || Math.abs(have - i.wantEndsAt.getTime()) > HOUR) {
      fix.endsAt = i.wantEndsAt;
      notes.push(`end date ${have ? new Date(have).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "none"} → ${i.wantEndsAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}`);
    }
  }
  return notes.length ? { fix, note: `Someone changed this campaign on Meta, so Topsqill put back what was approved: ${notes.join(", ")}.` } : null;
}

/**
 * Puts the approved budget and end date back on Meta now, if Meta has something else. Throws Meta's
 * own message when it refuses, so the person who asked sees why.
 */
export async function restoreOnMeta(q: Q, ctx: MetaCtx, c: Row, d: Row) {
  const adsetId = d.external?.adsetId as string | undefined;
  if (!adsetId) throw new Error("This campaign has no Meta ad set yet.");
  const meta = await metaAdsetNow(ctx, adsetId);
  const drift = budgetDrift({ lifetime: c.advanced?.budgetType === "lifetime", wantDailyPaise: Number(d.daily_budget_paise) || 0, wantEndsAt: c.ends_at ? new Date(c.ends_at) : null, meta });
  if (!drift) return { changed: false, note: "Meta already has the approved budget and end date." };
  try { await metaUpdateAdset(ctx, adsetId, drift.fix); }
  catch (e) { await logChange(q, c.id, "restored", `Tried to put back ${drift.note.split(": ")[1] ?? "the budget"} but Meta refused: ${(e as Error).message}`, drift.fix, false); throw e; }
  await logChange(q, c.id, "restored", drift.note, drift.fix);
  return { changed: true, note: drift.note };
}

export async function logChange(q: Q, campaignId: string, kind: string, note: string, detail: unknown, ok = true) {
  await q("insert into campaign_optimizations (id, campaign_id, kind, note, detail, ok) values ($1,$2,$3,$4,$5,$6)",
    [randomUUID(), campaignId, kind, note.slice(0, 500), JSON.stringify(detail ?? null), ok]);
}

type Row = Record<string, any>;
export type Notify = (n: { userId: string; title: string; body: string; targetType: string; targetId: string }) => Promise<unknown>;

/**
 * One autopilot pass over a live Meta delivery. Called on each sync; does nothing most of the time.
 * `lastDaysSpendPaise` comes from the stored day-by-day numbers.
 */
export async function runAutopilot(q: Q, ctx: MetaCtx, c: Row, d: Row, opts: {
  housing: boolean; lastDaysSpendPaise: number[]; notify?: Notify; now?: number;
  versionStats?: Omit<VersionStat, "paused">[];
  budget?: Omit<BudgetInput, "dailyPaise">;
  /** All-time views and people reached, and the day-by-day numbers (oldest first), for staleness. */
  totals?: { impressions: number; reach: number; leads: number; spendPaise: number };
  days?: { impressions: number; clicks: number }[];
  ages?: { value: string; spendPaise: number; leads: number }[];
  objective?: string;
}) {
  const now = opts.now ?? Date.now();
  const adsetId = d.external?.adsetId as string | undefined;
  if (!adsetId || c.status !== "active") return;
  const ext = (d.external ?? {}) as Row;
  if (ext.autopilotAt && now - new Date(ext.autopilotAt).getTime() < DRIFT_EVERY_MS) return;
  await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ autopilotAt: new Date(now).toISOString() })]);

  // Ads launched with a long name lost their "version N" label to Meta's 100-character limit, which
  // is how results are matched to versions. Put it back once.
  if (!ext.versionNames) {
    const vids = Object.entries(ext).filter(([k, v]) => /^adId(_\d)?$/.test(k) && typeof v === "string").map(([k, v]) => ({ n: k === "adId" ? 1 : Number(k.split("_")[1]), adId: v as string }));
    if (vids.length > 1) for (const v of vids) await metaRenameAd(ctx, v.adId, metaName(String(c.name ?? ""), `version ${v.n}`));
    await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ versionNames: true })]);
  }

  const meta = await metaAdsetNow(ctx, adsetId);
  const lifetime = c.advanced?.budgetType === "lifetime";

  // Always: what was approved is what runs.
  const drift = budgetDrift({ lifetime, wantDailyPaise: Number(d.daily_budget_paise) || 0, wantEndsAt: c.ends_at ? new Date(c.ends_at) : null, meta });
  if (drift) {
    try {
      await metaUpdateAdset(ctx, adsetId, drift.fix);
      await logChange(q, c.id, "restored", drift.note, drift.fix);
      if (opts.notify) await opts.notify({ userId: c.owner_id, title: "Campaign put back on Meta", body: drift.note, targetType: "campaign", targetId: c.id }).catch(() => null);
    } catch (e) {
      const [last] = await q<Row>("select kind, ok from campaign_optimizations where campaign_id = $1 order by created_at desc limit 1", [c.id]);
      if (!(last?.kind === "restored" && last.ok === false)) await logChange(q, c.id, "restored", `Tried to put back ${drift.note.split(": ")[1] ?? "the budget"} but Meta refused: ${(e as Error).message}`, drift.fix, false);
    }
    return;   // one change per pass
  }

  if (!c.auto_optimize) return;
  const [last] = await q<Row>("select created_at from campaign_optimizations where campaign_id = $1 and ok and kind <> 'restored' order by created_at desc limit 1", [c.id]);
  const lastChangeAt = Math.max(new Date(c.launched_at ?? d.created_at ?? now).getTime(), last ? new Date(last.created_at).getTime() : 0);
  const states = (d.stats?.meta ?? []) as { name: string; status: string }[];
  const ads = states.filter((x) => x.name.startsWith("Ad:"));
  const days = Math.max(1, Math.round(((c.ends_at ? new Date(c.ends_at).getTime() : now) - new Date(c.launched_at ?? now).getTime()) / DAY));
  const step = nextRescueStep({
    now, lastChangeAt, learning: meta.learning_stage_info?.status, adsActive: ads.length > 0 && ads.some((x) => x.status === "ACTIVE"),
    dailyTargetPaise: lifetime ? (Number(meta.lifetime_budget) || 0) / days : Number(meta.daily_budget) || Number(d.daily_budget_paise) || 0,
    lastDaysSpendPaise: opts.lastDaysSpendPaise, targeting: meta.targeting ?? {}, bidStrategy: meta.bid_strategy, bidAmount: Number(meta.bid_amount) || undefined,
    housing: opts.housing, ownAudience: !!c.advanced?.audiences?.include?.length,
  });
  if (!step) {
    if (waitReason({ now, lastChangeAt, learning: meta.learning_stage_info?.status })) return;
    // Text versions: the weakest one stops once each has had a fair run.
    const ids = Object.entries(ext).filter(([k, v]) => /^adId(_\d)?$/.test(k) && typeof v === "string").map(([k, v]) => ({ n: k === "adId" ? 1 : Number(k.split("_")[1]), adId: v as string }));
    if (ids.length > 1 && opts.versionStats?.length) {
      const paused = new Set<number>((ext.pausedVersions ?? []) as number[]);
      const pick = versionToPause(opts.versionStats.map((v) => ({ ...v, paused: paused.has(v.n) })).filter((v) => ids.some((x) => x.n === v.n)));
      const ad = pick && ids.find((x) => x.n === pick.n);
      if (pick && ad) {
        try { await metaSetStatus(ctx, ad.adId, false); } catch (e) { await logChange(q, c.id, "pause_version", `Wanted to pause text version ${pick.n}, but Meta refused: ${(e as Error).message}`, { n: pick.n }, false); return; }
        paused.add(pick.n);
        await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ pausedVersions: [...paused].sort() })]);
        await q("update campaigns set optimized_at = now(), optimize_note = $2, updated_at = now() where id = $1", [c.id, pick.note]);
        await logChange(q, c.id, "pause_version", pick.note, { n: pick.n });
        if (opts.notify) await opts.notify({ userId: c.owner_id, title: "AI adjusted your campaign", body: pick.note, targetType: "campaign", targetId: c.id }).catch(() => null);
        return;
      }
    }
    // A stale ad: bring back a paused text version for fresh wording, or ask for a new one.
    const stale = opts.totals ? staleReason({ impressions: opts.totals.impressions, reach: opts.totals.reach, days: opts.days ?? [] }) : null;
    if (stale) {
      const paused = new Set<number>((ext.pausedVersions ?? []) as number[]);
      const back = (opts.versionStats ?? []).filter((v) => paused.has(v.n)).sort((a, b) => b.clicks / Math.max(b.impressions, 1) - a.clicks / Math.max(a.impressions, 1))[0];
      const ad = back && ids.find((x) => x.n === back.n);
      if (ad) {
        try { await metaSetStatus(ctx, ad.adId, true); } catch (e) { await logChange(q, c.id, "fresh_version", `Wanted to bring back text version ${back.n}, but Meta refused: ${(e as Error).message}`, { n: back.n }, false); return; }
        paused.delete(back.n);
        await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ pausedVersions: [...paused].sort() })]);
        const note = `The ad is getting stale (${stale}), so text version ${back.n} is running again for fresh wording.`;
        await q("update campaigns set optimized_at = now(), optimize_note = $2, updated_at = now() where id = $1", [c.id, note]);
        await logChange(q, c.id, "fresh_version", note, { n: back.n });
        return;
      }
      const [prev] = await q<Row>("select 1 from campaign_optimizations where campaign_id = $1 and kind = 'advice_fresh_text' and created_at > now() - interval '7 days' limit 1", [c.id]);
      if (!prev) {
        const note = `The ad is getting stale (${stale}). Use "Improve with AI" to write a fresh version, then duplicate the campaign with it.`;
        await logChange(q, c.id, "advice_fresh_text", note, null);
        if (opts.notify) await opts.notify({ userId: c.owner_id, title: "Your ad needs fresh wording", body: note, targetType: "campaign", targetId: c.id }).catch(() => null);
      }
    }
    // An age group that only costs money.
    const age = opts.ages ? deadAgeStep({ ages: opts.ages, targetCplPaise: opts.budget?.targetCplPaise ?? 0, targeting: meta.targeting ?? {}, housing: opts.housing }) : null;
    if (age) {
      try { await metaPatchAdset(ctx, adsetId, age.body); } catch (e) { await logChange(q, c.id, age.kind, `Wanted to narrow the ages, but Meta refused: ${(e as Error).message}`, age.body, false); return; }
      const adv = { ...(c.advanced ?? {}), ...age.advanced } as Row;
      await q("update campaigns set advanced = $2, optimized_at = now(), optimize_note = $3, updated_at = now() where id = $1", [c.id, JSON.stringify(adv), age.note]);
      await logChange(q, c.id, age.kind, age.note, age.body);
      if (opts.notify) await opts.notify({ userId: c.owner_id, title: "AI adjusted your campaign", body: age.note, targetType: "campaign", targetId: c.id }).catch(() => null);
      return;
    }
    // Recent leads much dearer than usual: a cost cap at 1.2x the usual.
    const cap = opts.totals && opts.budget ? costCapStep({ leads: opts.totals.leads, spendPaise: opts.totals.spendPaise, last3: opts.budget.lastDays.slice(0, 3), bidStrategy: meta.bid_strategy, objective: opts.objective ?? "leads" }) : null;
    if (cap) {
      try { await metaPatchAdset(ctx, adsetId, { bid_strategy: "COST_CAP", bid_amount: cap.bidPaise }); } catch (e) { await logChange(q, c.id, "cost_cap", `Wanted to set a cost cap of ${rupees(cap.bidPaise)}, but Meta refused: ${(e as Error).message}`, null, false); return; }
      const adv = { ...(c.advanced ?? {}), bidStrategy: "cost_cap", costCapInr: Math.round(cap.bidPaise / 100) } as Row;
      await q("update campaigns set advanced = $2, optimized_at = now(), optimize_note = $3, updated_at = now() where id = $1", [c.id, JSON.stringify(adv), cap.note]);
      await logChange(q, c.id, "cost_cap", cap.note, { bidPaise: cap.bidPaise });
      if (opts.notify) await opts.notify({ userId: c.owner_id, title: "AI adjusted your campaign", body: cap.note, targetType: "campaign", targetId: c.id }).catch(() => null);
      return;
    }
    // Budget: more for a winner (inside what was approved), less for a loser.
    if (lifetime || !opts.budget) return;
    const move = budgetMove({ ...opts.budget, dailyPaise: Number(meta.daily_budget) || Number(d.daily_budget_paise) || 0 });
    if (!move) return;
    if (move.kind === "suggest_topup") {
      const [prev] = await q<Row>("select 1 from campaign_optimizations where campaign_id = $1 and kind = 'suggest_topup' limit 1", [c.id]);
      if (prev) return;
      await logChange(q, c.id, move.kind, move.note, null);
      if (opts.notify) await opts.notify({ userId: c.owner_id, title: "Your ad is bringing cheap leads", body: move.note, targetType: "campaign", targetId: c.id }).catch(() => null);
      return;
    }
    try { await metaSetBudget(ctx, adsetId, move.dailyPaise!); } catch (e) { await logChange(q, c.id, move.kind, `Wanted to change the budget to ${rupees(move.dailyPaise!)} a day, but Meta refused: ${(e as Error).message}`, { dailyPaise: move.dailyPaise }, false); return; }
    await q("update campaign_deliveries set daily_budget_paise = $2 where id = $1", [d.id, move.dailyPaise]);
    await q("update campaigns set optimized_at = now(), optimize_note = $2, updated_at = now() where id = $1", [c.id, move.note]);
    await logChange(q, c.id, move.kind, move.note, { dailyPaise: move.dailyPaise });
    if (opts.notify) await opts.notify({ userId: c.owner_id, title: "AI adjusted your campaign", body: move.note, targetType: "campaign", targetId: c.id }).catch(() => null);
    return;
  }
  try {
    await metaPatchAdset(ctx, adsetId, step.body);
  } catch (e) {
    await logChange(q, c.id, step.kind, `Wanted to help Meta spend the budget (${step.kind.replace(/_/g, " ")}), but Meta refused: ${(e as Error).message}`, step.body, false);
    return;
  }
  // Keep Topsqill's record of the settings in step with Meta, so "Check on Meta" still matches.
  if (step.advanced) {
    const adv = { ...(c.advanced ?? {}) } as Row;
    for (const [k, v] of Object.entries(step.advanced)) { if (v === undefined) delete adv[k]; else adv[k] = v; }
    await q("update campaigns set advanced = $2, optimized_at = now(), optimize_note = $3, updated_at = now() where id = $1", [c.id, JSON.stringify(adv), step.note]);
  } else {
    await q("update campaigns set optimized_at = now(), optimize_note = $2, updated_at = now() where id = $1", [c.id, step.note]);
  }
  if (step.radiusKm) await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ radiusKm: step.radiusKm })]);
  await logChange(q, c.id, step.kind, step.note, step.body);
  if (opts.notify) await opts.notify({ userId: c.owner_id, title: "AI adjusted your campaign", body: step.note, targetType: "campaign", targetId: c.id }).catch(() => null);
}

/* ------------------------------- LinkedIn ------------------------------- */

export const BID_GAP_MS = 2 * DAY;          // let LinkedIn settle for two days between bid changes

export type BidInput = {
  now: number;
  lastChangeAt: number;             // launch, or the last bid change
  adsActive: boolean;               // at least one ad approved by LinkedIn and running
  dailyTargetPaise: number;
  lastDaysSpendPaise: number[];     // full days, most recent first
  cpcPaise: number;                 // the most paid per click now
  ceilingPaise: number;             // never above this
};

/**
 * LinkedIn's auction: a campaign whose most-paid-per-click is too low barely spends. When it spends
 * under half its daily budget two full days running, raise the bid ~20% (whole rupees), never past
 * the ceiling; at the ceiling, say so once instead.
 */
export function linkedinBidStep(i: BidInput): { kind: "raise_cpc"; cpcPaise: number; note: string } | { kind: "bid_ceiling"; note: string } | null {
  if (!i.adsActive || i.dailyTargetPaise <= 0 || i.cpcPaise <= 0) return null;
  if (i.now - i.lastChangeAt < BID_GAP_MS) return null;
  const [y, before] = i.lastDaysSpendPaise;
  if (y === undefined || before === undefined) return null;
  const half = i.dailyTargetPaise * 0.5;
  if (y >= half || before >= half) return null;
  const next = Math.min(Math.round((i.cpcPaise * 1.2) / 100) * 100, i.ceilingPaise);
  if (next <= i.cpcPaise) {
    return { kind: "bid_ceiling", note: `LinkedIn is still spending under half of the ${rupees(i.dailyTargetPaise)} a day, and the most paid per click is already at the ceiling (${rupees(i.ceilingPaise)}). Raise the ceiling in Admin → Ads → LinkedIn, or move this budget to another platform.` };
  }
  return { kind: "raise_cpc", cpcPaise: next, note: `LinkedIn spent only ${rupees(before)} and ${rupees(y)} of the ${rupees(i.dailyTargetPaise)} a day on the last two days, so the most paid per click went up from ${rupees(i.cpcPaise)} to ${rupees(next)} to win more of LinkedIn's auctions.` };
}

/* ------------------------- budget between platforms ------------------------- */

export type PlatformResult = { platform: string; dailyPaise: number; spendPaise: number; qualified: number; floorPaise: number };

/**
 * Moves ~20% of a day's budget from the platform with the costliest qualified leads to the one with
 * the cheapest. Needs 4+ qualified leads in all; a platform only loses budget once it has spent at
 * least what a lead costs on the best one (a fair chance), and never drops under its own minimum.
 */
export function budgetShift(rows: PlatformResult[]) {
  const live = rows.filter((r) => r.dailyPaise > 0);
  if (live.length < 2 || live.reduce((a, r) => a + r.qualified, 0) < 4) return null;
  const cpl = (r: PlatformResult) => (r.qualified ? r.spendPaise / r.qualified : Infinity);
  const ranked = [...live].sort((a, b) => cpl(a) - cpl(b));
  const best = ranked[0];
  if (!Number.isFinite(cpl(best))) return null;
  const worst = [...ranked].reverse().find((r) => r !== best && r.spendPaise >= cpl(best) && r.dailyPaise > r.floorPaise);
  if (!worst || cpl(worst) - cpl(best) < cpl(best) * 0.15) return null;
  const shiftPaise = Math.min(Math.round(worst.dailyPaise * 0.2), worst.dailyPaise - worst.floorPaise);
  if (shiftPaise <= 0) return null;
  return { from: worst.platform, to: best.platform, shiftPaise, fromDaily: worst.dailyPaise - shiftPaise, toDaily: best.dailyPaise + shiftPaise, fromCpl: cpl(worst), toCpl: cpl(best) };
}
