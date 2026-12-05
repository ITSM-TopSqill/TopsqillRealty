/**
 * Advanced (Ads Manager style) settings a member can set on a campaign before it goes for
 * review. Every field is optional: a campaign with none set launches exactly as it always has
 * (Leads objective, standard lead form, Advantage+ audience, automatic placements, lowest cost).
 * Applies to Facebook and Instagram; Google Search ads are unaffected.
 */
export type Advanced = {
  objective?: "leads" | "traffic" | "awareness";
  /** Leads only: "intent" adds Meta's review-and-confirm step to the form (fewer, more serious leads). */
  leadForm?: "volume" | "intent";
  /** Leads only: optimise for any lead, or for people likely to talk further (QUALITY_LEAD). */
  optimizeFor?: "leads" | "quality_leads";
  ageMin?: number;
  ageMax?: number;            // 65 means 65 and over
  genders?: "all" | "men" | "women";
  interests?: { id: string; name: string }[];
  /** Let Meta reach beyond the audience above. Off automatically when an age range, gender or interests are set. */
  advantageAudience?: boolean;
  placements?: "automatic" | { facebook: string[]; instagram: string[] };
  bidStrategy?: "lowest_cost" | "cost_cap";
  /** Cost cap: the most to pay per result, in rupees. */
  costCapInr?: number;
};

export const FACEBOOK_POSITIONS = ["feed", "story", "facebook_reels", "marketplace", "video_feeds", "search", "right_hand_column", "instream_video"] as const;
// Explore is left out: Meta's changelog says it's gone from v26, its placement page still lists it.
export const INSTAGRAM_POSITIONS = ["stream", "story", "reels", "profile_feed", "ig_search"] as const;

const int = (v: unknown, lo: number, hi: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : undefined;
};

/** Keeps only valid values; throws a member-readable message for combinations Meta would refuse. */
export function sanitizeAdvanced(input: unknown): Advanced {
  const a = (input && typeof input === "object" ? input : {}) as Record<string, any>;
  const out: Advanced = {};
  if (["leads", "traffic", "awareness"].includes(a.objective)) out.objective = a.objective;
  if (["volume", "intent"].includes(a.leadForm)) out.leadForm = a.leadForm;
  if (["leads", "quality_leads"].includes(a.optimizeFor)) out.optimizeFor = a.optimizeFor;
  if (a.ageMin != null) out.ageMin = int(a.ageMin, 18, 65);
  if (a.ageMax != null) out.ageMax = int(a.ageMax, 18, 65);
  if (out.ageMin != null && out.ageMax != null && out.ageMin > out.ageMax) throw new Error("The youngest age can't be above the oldest.");
  if (["all", "men", "women"].includes(a.genders)) out.genders = a.genders;
  if (Array.isArray(a.interests)) {
    out.interests = a.interests
      .filter((x: any) => x && /^\d{3,25}$/.test(String(x.id)) && typeof x.name === "string")
      .slice(0, 10).map((x: any) => ({ id: String(x.id), name: String(x.name).slice(0, 80) }));
  }
  if (typeof a.advantageAudience === "boolean") out.advantageAudience = a.advantageAudience;
  if (a.placements === "automatic") out.placements = "automatic";
  else if (a.placements && typeof a.placements === "object") {
    const fb = (Array.isArray(a.placements.facebook) ? a.placements.facebook : []).filter((p: string) => (FACEBOOK_POSITIONS as readonly string[]).includes(p));
    const ig = (Array.isArray(a.placements.instagram) ? a.placements.instagram : []).filter((p: string) => (INSTAGRAM_POSITIONS as readonly string[]).includes(p));
    if (!fb.length && !ig.length) throw new Error("Pick at least one placement, or choose automatic placements.");
    out.placements = { facebook: [...new Set<string>(fb)], instagram: [...new Set<string>(ig)] };
  }
  if (["lowest_cost", "cost_cap"].includes(a.bidStrategy)) out.bidStrategy = a.bidStrategy;
  if (a.costCapInr != null) out.costCapInr = int(a.costCapInr, 1, 1_000_000);
  if (out.bidStrategy === "cost_cap" && !out.costCapInr) throw new Error("Set the most you'll pay per result for a cost cap.");
  return out;
}

/** Whether the member narrowed the audience themselves (which turns Advantage+ audience off). */
export const narrowed = (a: Advanced) =>
  (a.ageMin != null && a.ageMin !== 18 && a.ageMin !== 25) || (a.ageMax != null && a.ageMax < 65) ||
  (a.genders != null && a.genders !== "all") || !!a.interests?.length;

/**
 * The Meta fields these settings become. Under the housing category Meta fixes age to 18-65+,
 * forbids choosing a gender, and allows interests only from its approved list (the search
 * already returns those), so age and gender are dropped there.
 */
export function metaFields(a: Advanced | null | undefined, housing: boolean) {
  const adv = a ?? {};
  const objective = adv.objective ?? "leads";
  const audienceSet = !housing && narrowed(adv);
  const targeting: Record<string, unknown> = {};
  if (!housing) {
    if (audienceSet) {
      targeting.age_min = adv.ageMin ?? 18;
      if (adv.ageMax != null && adv.ageMax < 65) targeting.age_max = adv.ageMax;
      if (adv.genders === "men") targeting.genders = [1];
      if (adv.genders === "women") targeting.genders = [2];
    } else {
      targeting.age_min = 25;                                   // the long-standing default
    }
  }
  if (adv.interests?.length) targeting.flexible_spec = [{ interests: adv.interests.map((i) => ({ id: i.id, name: i.name })) }];
  if (adv.placements && adv.placements !== "automatic") {
    const pubs = [...(adv.placements.facebook.length ? ["facebook"] : []), ...(adv.placements.instagram.length ? ["instagram"] : [])];
    targeting.publisher_platforms = pubs;
    if (adv.placements.facebook.length) targeting.facebook_positions = adv.placements.facebook;
    if (adv.placements.instagram.length) targeting.instagram_positions = adv.placements.instagram;
  } else {
    targeting.publisher_platforms = ["facebook", "instagram"];
  }
  // A member's own age/gender/interests are firm limits only with Advantage+ audience off.
  const advantage = audienceSet || (adv.interests?.length ?? 0) > 0 ? false : adv.advantageAudience ?? true;
  targeting.targeting_automation = { advantage_audience: advantage ? 1 : 0 };

  const campaignObjective = objective === "traffic" ? "OUTCOME_TRAFFIC" : objective === "awareness" ? "OUTCOME_AWARENESS" : "OUTCOME_LEADS";
  const adset: Record<string, unknown> = objective === "traffic"
    ? { optimization_goal: "LINK_CLICKS", billing_event: "IMPRESSIONS", destination_type: "WEBSITE" }
    : objective === "awareness"
      ? { optimization_goal: "REACH", billing_event: "IMPRESSIONS" }
      : { optimization_goal: adv.optimizeFor === "quality_leads" ? "QUALITY_LEAD" : "LEAD_GENERATION", billing_event: "IMPRESSIONS", destination_type: "ON_AD" };
  // Cost caps for enquiries and visits only: how they behave on reach (billed per 1,000) isn't documented clearly enough.
  if (adv.bidStrategy === "cost_cap" && adv.costCapInr && objective !== "awareness") { adset.bid_strategy = "COST_CAP"; adset.bid_amount = adv.costCapInr * 100; }
  else adset.bid_strategy = "LOWEST_COST_WITHOUT_CAP";

  return { objective, campaignObjective, adset, targeting, leadFormIntent: objective === "leads" && adv.leadForm === "intent" };
}

/** A short plain-English summary for the campaign page and the admin review queue. */
export function describeAdvanced(a: Advanced | null | undefined): string[] {
  if (!a) return [];
  const out: string[] = [];
  if (a.objective === "traffic") out.push("Goal: visits to the listing page");
  if (a.objective === "awareness") out.push("Goal: reach as many people as possible");
  if (a.leadForm === "intent") out.push("Higher-intent lead form");
  if (a.optimizeFor === "quality_leads") out.push("Optimised for quality leads");
  if (a.ageMin != null || a.ageMax != null) out.push(`Ages ${a.ageMin ?? 18}–${a.ageMax == null || a.ageMax >= 65 ? "65+" : a.ageMax}`);
  if (a.genders === "men") out.push("Men only");
  if (a.genders === "women") out.push("Women only");
  if (a.interests?.length) out.push(`Interests: ${a.interests.map((i) => i.name).join(", ")}`);
  if (a.placements && a.placements !== "automatic") out.push(`Placements: ${[...a.placements.facebook.map((p) => `Facebook ${p}`), ...a.placements.instagram.map((p) => `Instagram ${p}`)].join(", ")}`);
  if (a.bidStrategy === "cost_cap" && a.costCapInr && a.objective !== "awareness") out.push(`Cost cap ₹${a.costCapInr} per result`);
  if (a.advantageAudience === false) out.push("Advantage+ audience off");
  return out;
}
