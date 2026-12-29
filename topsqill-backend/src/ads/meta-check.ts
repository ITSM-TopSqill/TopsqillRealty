/**
 * "Check on Meta": reads a running campaign back from Meta and sets each setting the member chose
 * beside what Meta actually has, so nobody has to open Ads Manager to trust that it was applied.
 */
import { metaRead, type MetaCtx } from "./meta";

export type CheckRow = { label: string; chose: string; meta: string; ok: boolean | null };

/** What Topsqill asked Meta for (built from the campaign the same way the launch builds it). */
export type Expected = {
  campaignObjective: string;
  optimizationGoal: string;
  housing: boolean;
  targeting: Record<string, any>;
  adset: Record<string, any>;
  lifetime: boolean;
  budgetPaise: number;          // daily, or the total when lifetime
  endsAt: Date | null;
  radiusKm: number;
  cta: string;
  leadForm: boolean;
  headline: string | null;
  primaryText: string | null;
  features: Record<string, { enroll_status: string }> | null;
  ownAudiences: number;
};

export type ReadBack = {
  campaign: { objective?: string; special_ad_categories?: string[] };
  adset: Record<string, any> | null;
  ads: { name?: string; creative?: { call_to_action_type?: string; object_story_spec?: Record<string, any>; degrees_of_freedom_spec?: Record<string, any> } }[];
};

export async function metaReadBack(ctx: Pick<MetaCtx, "token" | "version">, campaignId: string): Promise<ReadBack> {
  const [campaign, sets, ads] = await Promise.all([
    metaRead<ReadBack["campaign"]>(ctx, campaignId, "objective,special_ad_categories"),
    metaRead<{ data?: Record<string, any>[] }>(ctx, `${campaignId}/adsets`,
      "optimization_goal,bid_strategy,bid_amount,daily_budget,lifetime_budget,end_time,targeting,frequency_control_specs,adset_schedule,learning_stage_info"),
    metaRead<{ data?: ReadBack["ads"] }>(ctx, `${campaignId}/ads`, "name,creative{call_to_action_type,object_story_spec,degrees_of_freedom_spec}"),
  ]);
  return { campaign, adset: sets.data?.[0] ?? null, ads: ads.data ?? [] };
}

const OBJECTIVE: Record<string, string> = { OUTCOME_LEADS: "Get enquiries", OUTCOME_TRAFFIC: "Get visits", OUTCOME_AWARENESS: "Get seen" };
const GOAL: Record<string, string> = { LEAD_GENERATION: "People likely to enquire", QUALITY_LEAD: "People likely to follow through", LINK_CLICKS: "Taps to the page", REACH: "Most people reached" };
const BUTTON: Record<string, string> = {
  LEARN_MORE: "Learn more", BOOK_TRAVEL: "Book now", GET_QUOTE: "Get quote", APPLY_NOW: "Apply now", SIGN_UP: "Sign up", GET_OFFER: "Get offer",
  SUBSCRIBE: "Subscribe", DOWNLOAD: "Download", CONTACT_US: "Contact us", SHOP_NOW: "Shop now", ORDER_NOW: "Order now", REQUEST_TIME: "Request time",
};
const FEATURE: Record<string, string> = {
  image_touchups: "Photo touch-ups", image_brightness_and_contrast: "Brightness and contrast", image_animation: "Photo animation", adapt_to_placement: "Fit to placement",
  video_auto_crop: "Video crop to placement", enhance_cta: "Button text", text_optimizations: "Text rearranging", inline_comment: "Comments under the ad",
};
const FB: Record<string, string> = { feed: "Facebook feed", story: "Facebook Stories", facebook_reels: "Facebook Reels", marketplace: "Marketplace", video_feeds: "Facebook video feeds", search: "Facebook search", right_hand_column: "Right column", instream_video: "In-stream videos" };
const IG: Record<string, string> = { stream: "Instagram feed", story: "Instagram Stories", reels: "Instagram Reels", profile_feed: "Instagram profile feed", ig_search: "Instagram search", explore: "Instagram Explore", explore_home: "Instagram Explore home" };

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
const sameSet = (a: unknown[] = [], b: unknown[] = []) => a.length === b.length && a.map(String).every((x) => b.map(String).includes(x));
const ages = (min?: number, max?: number) => `${min ?? 18}–${max == null || max >= 65 ? "65+" : max}`;
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const genders = (g?: number[]) => (!g?.length || g.includes(0) || g.length === 2 ? "Everyone" : g[0] === 1 ? "Men" : "Women");

/** One row per setting, ✓ when Meta has what was chosen, ✗ when it doesn't, no mark for facts with nothing to compare. */
export function compareMeta(e: Expected, got: ReadBack): CheckRow[] {
  const rows: CheckRow[] = [];
  const row = (label: string, chose: string, meta: string, ok: boolean | null) => rows.push({ label, chose, meta, ok });
  const t = got.adset?.targeting ?? {};
  const s = got.adset ?? {};

  row("What the ads do", OBJECTIVE[e.campaignObjective] ?? e.campaignObjective, OBJECTIVE[got.campaign.objective ?? ""] ?? got.campaign.objective ?? "—", got.campaign.objective === e.campaignObjective);
  row("Meta looks for", GOAL[e.optimizationGoal] ?? e.optimizationGoal, GOAL[s.optimization_goal] ?? s.optimization_goal ?? "—", s.optimization_goal === e.optimizationGoal);
  const housingOn = (got.campaign.special_ad_categories ?? []).includes("HOUSING");
  row("Housing rules", e.housing ? "On" : "Off", housingOn ? "On" : "Off", housingOn === e.housing);

  if (e.housing) {
    row("Ages", "18–65+ (housing rules)", ages(t.age_min, t.age_max), null);
  } else {
    const range = e.targeting.age_range as number[] | undefined;
    if (range) {
      const gotRange = (t.age_range as number[] | undefined) ?? [t.age_min, t.age_max ?? 65];
      row("Ages (a suggestion to Meta)", ages(range[0], range[1]), ages(gotRange[0], gotRange[1]), gotRange[0] === range[0] && (gotRange[1] ?? 65) === range[1]);
    } else {
      row("Ages", ages(e.targeting.age_min, e.targeting.age_max), ages(t.age_min, t.age_max), (t.age_min ?? 18) === (e.targeting.age_min ?? 18) && (t.age_max ?? 65) === (e.targeting.age_max ?? 65));
    }
    row("Gender", genders(e.targeting.genders), genders(t.genders), genders(e.targeting.genders) === genders(t.genders));
  }

  const wantInterests = ((e.targeting.flexible_spec?.[0]?.interests ?? []) as { id: string; name: string }[]);
  const gotInterests = ((t.flexible_spec?.[0]?.interests ?? []) as { id: string; name: string }[]);
  if (wantInterests.length || gotInterests.length) {
    row("Interests", wantInterests.map((i) => i.name).join(", ") || "None", gotInterests.map((i) => i.name).join(", ") || "None", sameSet(wantInterests.map((i) => i.id), gotInterests.map((i) => i.id)));
  }
  if (e.targeting.locales?.length || t.locales?.length) {
    row("Languages", `${e.targeting.locales?.length ?? 0} chosen`, `${t.locales?.length ?? 0} set`, sameSet(e.targeting.locales, t.locales));
  }
  const wantAdv = e.targeting.targeting_automation?.advantage_audience;
  const gotAdv = t.targeting_automation?.advantage_audience;
  row("Let Meta find more people", wantAdv ? "On" : "Off", gotAdv == null ? "Not reported" : gotAdv ? "On" : "Off", gotAdv == null ? null : Number(gotAdv) === Number(wantAdv));

  if (e.targeting.facebook_positions || e.targeting.instagram_positions) {
    const want = [...(e.targeting.facebook_positions ?? []).map((p: string) => FB[p] ?? p), ...(e.targeting.instagram_positions ?? []).map((p: string) => IG[p] ?? p)];
    const have = [...((t.facebook_positions ?? []) as string[]).map((p) => FB[p] ?? p), ...((t.instagram_positions ?? []) as string[]).map((p) => IG[p] ?? p)];
    row("Placements", want.join(", "), have.join(", ") || "Automatic", sameSet(want, have));
  } else {
    const pubs = (t.publisher_platforms ?? []) as string[];
    const auto = !t.facebook_positions && !t.instagram_positions;
    row("Placements", "Automatic (Facebook and Instagram)", auto ? `Automatic (${pubs.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" and ") || "all"})` : "Chosen placements", auto && pubs.includes("facebook") && pubs.includes("instagram"));
  }

  const wantStatus = !!e.targeting.whatsapp_positions;
  const gotStatus = ((t.publisher_platforms ?? []) as string[]).includes("whatsapp");
  if (wantStatus || gotStatus) row("WhatsApp Status", wantStatus ? "On" : "Off", gotStatus ? "On" : "Off", wantStatus === gotStatus);

  const g = t.geo_locations ?? {};
  const radii = [...(g.custom_locations ?? []), ...(g.cities ?? [])].map((x: { radius?: number }) => Number(x.radius)).filter(Number.isFinite);
  row("Area", `${e.radiusKm} km around the place`, radii.length ? `${radii.length} place${radii.length > 1 ? "s" : ""}, ${[...new Set(radii)].join(" / ")} km` : g.countries ? "All of India" : "—", radii.includes(e.radiusKm));

  if (e.ownAudiences || t.custom_audiences?.length) {
    row("Your own audiences", `${e.ownAudiences}`, `${t.custom_audiences?.length ?? 0}`, (t.custom_audiences?.length ?? 0) === e.ownAudiences);
  }

  const wantCap = e.adset.bid_strategy === "COST_CAP";
  row("Bidding", wantCap ? `Cap at ${rupees(e.adset.bid_amount)} per result` : "Most results for the budget",
    s.bid_strategy === "COST_CAP" ? `Cap at ${rupees(Number(s.bid_amount))} per result` : s.bid_strategy ? "Most results for the budget" : "—",
    wantCap ? s.bid_strategy === "COST_CAP" && Number(s.bid_amount) === e.adset.bid_amount : s.bid_strategy !== "COST_CAP");

  const gotBudget = Number(e.lifetime ? s.lifetime_budget : s.daily_budget) || 0;
  row(e.lifetime ? "Total budget" : "Budget per day", rupees(e.budgetPaise), gotBudget ? rupees(gotBudget) : "—", gotBudget > 0 && Math.abs(gotBudget - Math.max(e.budgetPaise, 10000)) <= Math.max(100, e.budgetPaise * 0.01));
  if (e.endsAt) {
    const end = s.end_time ? new Date(s.end_time) : null;
    row("Ends", day(e.endsAt), end ? day(end) : "No end date", !!end && day(end) === day(e.endsAt));
  }
  if (e.adset.adset_schedule) row("Time schedule", "Only at the chosen times", s.adset_schedule?.length ? "Set" : "Not set", !!s.adset_schedule?.length);
  if (e.adset.frequency_control_specs) {
    const f = e.adset.frequency_control_specs[0], gf = s.frequency_control_specs?.[0];
    row("Times each person sees it", `${f.max_frequency}× every ${f.interval_days} days`, gf ? `${gf.max_frequency}× every ${gf.interval_days} days` : "Not set", !!gf && gf.max_frequency === f.max_frequency && gf.interval_days === f.interval_days);
  }

  // Meta lists ads in any order: the first headline and text belong to version 1 (or the only ad).
  const firstAd = got.ads.findIndex((a) => /(version 1|· ad)$/.test(String((a as { name?: string }).name ?? "")));
  const textAd = firstAd >= 0 ? firstAd : 0;
  got.ads.forEach((ad, i) => {
    const n = got.ads.length > 1 ? ` (ad ${i + 1})` : "";
    const cr = ad.creative ?? {};
    const spec = cr.object_story_spec ?? {};
    const body = spec.video_data ?? spec.link_data ?? {};
    row(`Button${n}`, BUTTON[e.cta] ?? e.cta, BUTTON[cr.call_to_action_type ?? ""] ?? cr.call_to_action_type ?? "—", cr.call_to_action_type === e.cta);
    if (e.leadForm) row(`Lead form${n}`, "Attached", body.call_to_action?.value?.lead_gen_form_id ? "Attached" : "Missing", !!body.call_to_action?.value?.lead_gen_form_id);
    if (i === textAd) {
      const title = body.title ?? body.name ?? body.child_attachments?.[0]?.name ?? "";
      if (e.headline) row("Headline", e.headline, title || "—", title === e.headline);
      if (e.primaryText) row("Main text", e.primaryText, body.message || "—", body.message === e.primaryText);
    }
    if (i === 0 && e.features) {
      const have = (cr.degrees_of_freedom_spec?.creative_features_spec ?? {}) as Record<string, { enroll_status?: string }>;
      for (const [k, v] of Object.entries(e.features)) {
        const h = have[k]?.enroll_status;
        row(`Meta AI: ${FEATURE[k] ?? k}`, v.enroll_status === "OPT_IN" ? "On" : "Off", h === "OPT_IN" ? "On" : h === "OPT_OUT" ? "Off" : "Meta decides", h === v.enroll_status);
      }
    }
  });

  const learning = s.learning_stage_info?.status as string | undefined;
  if (learning) {
    const words: Record<string, string> = { LEARNING: "Still learning", SUCCESS: "Learning done", FAIL: "Learning limited (too few results to finish)" };
    row("Meta's learning", "—", words[learning] ?? learning, null);
  }
  return rows;
}
