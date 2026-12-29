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
  /**
   * Also show on WhatsApp Status. Meta allows Status for ads that open a website, not its instant form,
   * so enquiry campaigns send people to the ad's page and its form instead (on every placement).
   */
  whatsappStatus?: boolean;
  bidStrategy?: "lowest_cost" | "cost_cap";
  /** Cost cap: the most to pay per result, in rupees. */
  costCapInr?: number;
  /** "daily" spreads the budget evenly per day; "lifetime" lets Meta spend the total when it works best. */
  budgetType?: "daily" | "lifetime";
  /** First day the ads run (YYYY-MM-DD, India time); empty = as soon as approved. */
  startDate?: string;
  /** Only show the ads on these days (0 = Sunday) between these hours. Needs a lifetime budget. */
  schedule?: { days: number[]; fromHour: number; toHour: number };
  /** Languages people use Facebook in (Meta locale keys). */
  languages?: { key: number; name: string }[];
  /** Reach campaigns: show the ad to one person at most this many times in this many days. */
  frequencyCap?: { times: number; days: number };
  /** The lead form people fill in (enquiry campaigns). */
  form?: LeadFormSpec;
  /** Run each headline/text version as its own ad in the same ad set; Meta favours the best one. */
  textVariants?: boolean;
  /** Meta's AI touch-ups, each on or off; unset = Meta's own default. */
  enhancements?: Partial<Record<EnhancementKey, boolean>>;
  /** The member's own audiences (ad_audiences ids): show only to / never show to these people. */
  audiences?: { include?: string[]; exclude?: string[] };
};

/**
 * Meta's Advantage+ creative features, grouped the way a member thinks about them. Features that
 * generate new picture content (AI backgrounds, uncropping) are left out on purpose: they can change
 * what a property or product looks like, and Topsqill ads show only what's real.
 */
export const ENHANCEMENTS = {
  touchups: ["image_touchups", "image_brightness_and_contrast"],
  animation: ["image_animation"],
  fitPlacements: ["adapt_to_placement", "video_auto_crop"],
  buttonText: ["enhance_cta"],
  rearrangeText: ["text_optimizations"],
  comments: ["inline_comment"],
} as const;
export type EnhancementKey = keyof typeof ENHANCEMENTS;

/** The creative's degrees_of_freedom_spec for the member's choices, or nothing when none were made. */
export function creativeFeatures(a: Advanced | null | undefined) {
  const e = a?.enhancements;
  if (!e || !Object.keys(e).length) return null;
  const spec: Record<string, { enroll_status: "OPT_IN" | "OPT_OUT" }> = {};
  for (const [k, on] of Object.entries(e)) {
    for (const f of ENHANCEMENTS[k as EnhancementKey] ?? []) spec[f] = { enroll_status: on ? "OPT_IN" : "OPT_OUT" };
  }
  return Object.keys(spec).length ? { creative_features_spec: spec } : null;
}

export const EXTRA_FIELDS = ["CITY", "POST_CODE", "WHATSAPP_NUMBER", "COMPANY_NAME", "JOB_TITLE"] as const;
export type LeadFormSpec = {
  introTitle?: string;
  introText?: string;
  /** The built-in "when do you need it / plan to buy" question (on by default). */
  askTimeline?: boolean;
  extraFields?: (typeof EXTRA_FIELDS)[number][];
  /** The member's own questions: free text, or multiple choice when options are given. */
  questions?: { label: string; options?: string[] }[];
  thanksTitle?: string;
  thanksBody?: string;
  thanksButton?: "website" | "call";
  /** Number the "Call" button rings (the member's business). */
  phone?: string;
  /**
   * Instant WhatsApp reply: the member's approved WhatsApp template ({{1}} = the person's first name).
   * The form then asks whether they want WhatsApp messages; only those who say yes get it.
   */
  whatsappReply?: string;
};

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : undefined);

function sanitizeForm(f: Record<string, any>): LeadFormSpec {
  const out: LeadFormSpec = {};
  const t = (k: keyof LeadFormSpec, max: number) => { const v = text(f[k], max); if (v) (out as any)[k] = v; };
  t("introTitle", 60); t("introText", 300); t("thanksTitle", 60); t("thanksBody", 160);
  if (typeof f.askTimeline === "boolean") out.askTimeline = f.askTimeline;
  if (Array.isArray(f.extraFields)) out.extraFields = [...new Set(f.extraFields.filter((x: string) => (EXTRA_FIELDS as readonly string[]).includes(x)))] as LeadFormSpec["extraFields"];
  if (Array.isArray(f.questions)) {
    out.questions = f.questions.map((q: any) => {
      const label = text(q?.label, 80);
      if (!label) return null;
      const options = Array.isArray(q.options) ? [...new Set(q.options.map((o: unknown) => text(o, 40)).filter(Boolean) as string[])].slice(0, 6) : [];
      if (options.length === 1) throw new Error(`"${label}" needs at least two choices, or none for a written answer.`);
      return options.length ? { label, options } : { label };
    }).filter(Boolean).slice(0, 3) as LeadFormSpec["questions"];
  }
  if (f.thanksButton === "website" || f.thanksButton === "call") out.thanksButton = f.thanksButton;
  if (typeof f.whatsappReply === "string" && f.whatsappReply.trim()) {
    const t = f.whatsappReply.trim().toLowerCase();
    if (!/^[a-z0-9_]{1,100}$/.test(t)) throw new Error("The WhatsApp template name has only small letters, numbers and _ (as it shows in WhatsApp Manager).");
    out.whatsappReply = t;
  }
  if (out.thanksButton === "call") {
    const digits = String(f.phone ?? "").replace(/[^\d+]/g, "");
    if (!/^\+?\d{10,13}$/.test(digits)) throw new Error("Add the phone number the Call button should ring.");
    out.phone = digits.startsWith("+") ? digits : `+91${digits.slice(-10)}`;
  }
  return out;
}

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
  if (a.whatsappStatus === true) out.whatsappStatus = true;
  if (["lowest_cost", "cost_cap"].includes(a.bidStrategy)) out.bidStrategy = a.bidStrategy;
  if (a.costCapInr != null) out.costCapInr = int(a.costCapInr, 1, 1_000_000);
  if (out.bidStrategy === "cost_cap" && !out.costCapInr) throw new Error("Set the most you'll pay per result for a cost cap.");
  if (a.budgetType === "daily" || a.budgetType === "lifetime") out.budgetType = a.budgetType;
  if (typeof a.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.startDate)) {
    const day = new Date(`${a.startDate}T00:00:00+05:30`).getTime();
    if (Number.isFinite(day) && day > Date.now() + 365 * 86_400_000) throw new Error("Start within the next year.");
    if (Number.isFinite(day) && day >= Date.now() - 86_400_000) out.startDate = a.startDate;   // a date in the past just means "start now"
  }
  if (a.schedule && typeof a.schedule === "object") {
    const days = [...new Set((Array.isArray(a.schedule.days) ? a.schedule.days : []).map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() as number[];
    const fromHour = int(a.schedule.fromHour, 0, 23) ?? 0, toHour = int(a.schedule.toHour, 1, 24) ?? 24;
    if (!days.length) throw new Error("Pick at least one day for the ad schedule.");
    if (toHour <= fromHour) throw new Error("The schedule has to end after it starts.");
    if (out.budgetType !== "lifetime") throw new Error("Showing ads only at certain times needs a total (lifetime) budget.");
    out.schedule = { days, fromHour, toHour };
  }
  if (Array.isArray(a.languages)) {
    out.languages = a.languages.filter((l: any) => l && Number.isInteger(Number(l.key)) && typeof l.name === "string")
      .slice(0, 8).map((l: any) => ({ key: Number(l.key), name: String(l.name).slice(0, 60) }));
    if (!out.languages.length) delete out.languages;
  }
  if (a.frequencyCap && typeof a.frequencyCap === "object") {
    out.frequencyCap = { times: int(a.frequencyCap.times, 1, 90) ?? 2, days: int(a.frequencyCap.days, 1, 90) ?? 7 };
  }
  if (typeof a.textVariants === "boolean") out.textVariants = a.textVariants;
  if (a.audiences && typeof a.audiences === "object") {
    const ids = (xs: unknown) => [...new Set((Array.isArray(xs) ? xs : []).map(String).filter((x) => /^[\w-]{8,40}$/.test(x)))].slice(0, 5);
    const include = ids(a.audiences.include), exclude = ids(a.audiences.exclude).filter((x) => !include.includes(x));
    if (include.length || exclude.length) out.audiences = { ...(include.length ? { include } : {}), ...(exclude.length ? { exclude } : {}) };
  }
  if (a.enhancements && typeof a.enhancements === "object") {
    const e: Partial<Record<EnhancementKey, boolean>> = {};
    for (const k of Object.keys(ENHANCEMENTS) as EnhancementKey[]) if (typeof a.enhancements[k] === "boolean") e[k] = a.enhancements[k];
    if (Object.keys(e).length) out.enhancements = e;
  }
  if (a.form && typeof a.form === "object") {
    const f = sanitizeForm(a.form);
    if (Object.keys(f).length) out.form = f;
  }
  return out;
}

/** Whether the member narrowed the audience themselves (which turns Advantage+ audience off). */
export const narrowed = (a: Advanced) =>
  (a.ageMin != null && a.ageMin !== 18 && a.ageMin !== 25) || (a.ageMax != null && a.ageMax < 65) ||
  (a.genders != null && a.genders !== "all") || !!a.interests?.length;

/**
 * What the ads are asked to do on Meta when the member hasn't chosen in Advanced settings, from the campaign's goal:
 * a form for enquiries, a tap through to the page for visits and sales, the widest reach for awareness.
 */
export function objectiveForGoal(goal: string | null | undefined): "leads" | "traffic" | "awareness" {
  const g = (goal ?? "").toLowerCase();
  if (/reach|awareness|engagement|brand|seen/.test(g)) return "awareness";
  if (/visit|traffic|website|conversion|sales|purchase|install|app |app$|shop|order/.test(g)) return "traffic";
  return "leads";   // lead generation, messages, calls, bookings, registrations, qualified buyers
}

/** The campaign's settings with the objective filled in from its goal when the member left it on the default. */
export function effectiveAdvanced<T extends { objective?: string } | null | undefined>(advanced: T, goal: string | null | undefined) {
  return throughPage({ ...(advanced ?? {}), objective: (advanced?.objective as Advanced["objective"]) ?? objectiveForGoal(goal) } as Advanced);
}

/** With WhatsApp Status, an enquiry campaign runs as visits to the ad's page: a cost cap per enquiry would be read as per visit, so it goes. */
function throughPage(a: Advanced): Advanced {
  if (!a.whatsappStatus || (a.objective ?? "leads") !== "leads") return a;
  const { bidStrategy: _bid, costCapInr: _cap, ...rest } = a;
  return { ...rest, objective: "traffic" };
}

/**
 * The Meta fields these settings become. Under the housing category Meta fixes age to 18-65+,
 * forbids choosing a gender, and allows interests only from its approved list (the search
 * already returns those), so age and gender are dropped there.
 */
export function metaFields(a: Advanced | null | undefined, housing: boolean) {
  const adv = throughPage(a ?? {});
  const objective = adv.objective ?? "leads";
  const audienceSet = !housing && narrowed(adv);
  // The member narrowed the audience but still asked Meta to find more people: Meta takes their
  // ages and interests as suggestions and may go beyond them (Advantage+ audience). Meta only keeps
  // a minimum age of up to 25 as a firm limit; anything else goes in as a suggested age range.
  const suggest = audienceSet && adv.advantageAudience === true;
  const targeting: Record<string, unknown> = {};
  if (!housing) {
    if (suggest) {
      const lo = adv.ageMin ?? 18, hi = adv.ageMax ?? 65;
      targeting.age_min = Math.min(lo, 25);
      if (lo > 25 || hi < 65) targeting.age_range = [lo, hi];
    } else if (audienceSet) {
      targeting.age_min = adv.ageMin ?? 18;
      if (adv.ageMax != null && adv.ageMax < 65) targeting.age_max = adv.ageMax;
      if (adv.genders === "men") targeting.genders = [1];
      if (adv.genders === "women") targeting.genders = [2];
    } else {
      targeting.age_min = 25;                                   // the long-standing default
    }
  }
  if (adv.languages?.length) targeting.locales = adv.languages.map((l) => l.key);
  if (adv.interests?.length) targeting.flexible_spec = [{ interests: adv.interests.map((i) => ({ id: i.id, name: i.name })) }];
  if (adv.placements && adv.placements !== "automatic") {
    const pubs = [...(adv.placements.facebook.length ? ["facebook"] : []), ...(adv.placements.instagram.length ? ["instagram"] : [])];
    targeting.publisher_platforms = pubs;
    if (adv.placements.facebook.length) targeting.facebook_positions = adv.placements.facebook;
    if (adv.placements.instagram.length) targeting.instagram_positions = adv.placements.instagram;
  } else {
    targeting.publisher_platforms = ["facebook", "instagram"];
  }
  if (adv.whatsappStatus) {
    // Meta only offers Status together with Instagram Stories.
    const pubs = targeting.publisher_platforms as string[];
    const stories = targeting.instagram_positions as string[] | undefined;
    if (targeting.facebook_positions || stories) targeting.instagram_positions = [...new Set([...(stories ?? []), "story"])];
    targeting.publisher_platforms = [...new Set([...pubs, "instagram", "whatsapp"])];
    targeting.whatsapp_positions = ["status"];
  }
  // A member's own age/gender/interests are firm limits only with Advantage+ audience off.
  const advantage = suggest ? true : audienceSet ? false : adv.advantageAudience ?? true;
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
  // Frequency caps are accepted only on reach-optimised ad sets.
  if (objective === "awareness" && adv.frequencyCap) {
    adset.frequency_control_specs = [{ event: "IMPRESSIONS", interval_days: adv.frequencyCap.days, max_frequency: adv.frequencyCap.times }];
  }
  const lifetime = adv.budgetType === "lifetime";
  if (lifetime && adv.schedule) {
    adset.pacing_type = ["day_parting"];
    adset.adset_schedule = [{ start_minute: adv.schedule.fromHour * 60, end_minute: adv.schedule.toHour * 60, days: adv.schedule.days, timezone_type: "ADVERTISER" }];
  }

  return { objective, campaignObjective, adset, targeting, lifetime, leadFormIntent: objective === "leads" && adv.leadForm === "intent" };
}

/** A short plain-English summary for the campaign page and the admin review queue. */
/** `qualityLeads: false` when Topsqill has no CRM dataset yet, so Meta optimises for leads instead. */
export function describeAdvanced(a: Advanced | null | undefined, opts: { qualityLeads?: boolean } = {}): string[] {
  if (!a) return [];
  const out: string[] = [];
  if (a.objective === "traffic") out.push("Goal: visits to the listing page");
  if (a.objective === "awareness") out.push("Goal: reach as many people as possible");
  if (a.leadForm === "intent") out.push("Higher-intent lead form");
  if (a.optimizeFor === "quality_leads") out.push(opts.qualityLeads === false ? "Optimised for leads (quality leads start once lead feedback to Meta is set up)" : "Optimised for quality leads");
  if (a.ageMin != null || a.ageMax != null) out.push(`Ages ${a.ageMin ?? 18}–${a.ageMax == null || a.ageMax >= 65 ? "65+" : a.ageMax}`);
  if (a.genders === "men") out.push("Men only");
  if (a.genders === "women") out.push("Women only");
  if (a.interests?.length) out.push(`Interests: ${a.interests.map((i) => i.name).join(", ")}`);
  if (a.placements && a.placements !== "automatic") {
    // The names members see on the settings page, not Meta's internal ones ("stream" is Instagram's feed).
    const FB: Record<string, string> = { feed: "feed", story: "Stories", facebook_reels: "Reels", marketplace: "Marketplace", video_feeds: "video feeds", search: "search results", right_hand_column: "right column", instream_video: "in-stream videos" };
    const IG: Record<string, string> = { stream: "feed", story: "Stories", reels: "Reels", profile_feed: "profile feed", ig_search: "search results" };
    out.push(`Placements: ${[...a.placements.facebook.map((p) => `Facebook ${FB[p] ?? p}`), ...a.placements.instagram.map((p) => `Instagram ${IG[p] ?? p}`)].join(", ")}`);
  }
  if (a.whatsappStatus) out.push("Also on WhatsApp Status, so enquiries come through the ad's page, not Meta's form");
  if (a.bidStrategy === "cost_cap" && a.costCapInr && a.objective !== "awareness" && !(a.whatsappStatus && a.objective !== "traffic")) out.push(`Cost cap ₹${a.costCapInr} per result`);
  if (a.advantageAudience === false) out.push("Advantage+ audience off");
  if (a.advantageAudience === true && narrowed(a)) out.push("Meta may reach beyond these ages and interests (Advantage+ audience)");
  if (a.budgetType === "lifetime") out.push("Lifetime budget");
  if (a.startDate) out.push(`Starts ${a.startDate}`);
  if (a.schedule) {
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    out.push(`Runs ${a.schedule.days.length === 7 ? "every day" : a.schedule.days.map((d) => names[d]).join(", ")} ${a.schedule.fromHour}:00–${a.schedule.toHour}:00`);
  }
  if (a.languages?.length) out.push(`Languages: ${a.languages.map((l) => l.name).join(", ")}`);
  if (a.objective === "awareness" && a.frequencyCap) out.push(`At most ${a.frequencyCap.times}× per person every ${a.frequencyCap.days} days`);
  if (a.textVariants) out.push("Tests each text version as its own ad");
  if (a.textVariants === false) out.push("Runs only the first headline and text");
  if (a.audiences?.include?.length) out.push(`Shown only to ${a.audiences.include.length} of your own audience${a.audiences.include.length > 1 ? "s" : ""}`);
  if (a.audiences?.exclude?.length) out.push(`Hidden from ${a.audiences.exclude.length} of your own audience${a.audiences.exclude.length > 1 ? "s" : ""}`);
  if (a.enhancements) {
    const names: Record<EnhancementKey, string> = { touchups: "photo touch-ups", animation: "photo animation", fitPlacements: "fit to placement", buttonText: "button text", rearrangeText: "text rearranging", comments: "comments under the ad" };
    const on = (Object.keys(a.enhancements) as EnhancementKey[]).filter((k) => a.enhancements![k]).map((k) => names[k]);
    const off = (Object.keys(a.enhancements) as EnhancementKey[]).filter((k) => a.enhancements![k] === false).map((k) => names[k]);
    if (on.length) out.push(`Meta AI on: ${on.join(", ")}`);
    if (off.length) out.push(`Meta AI off: ${off.join(", ")}`);
  }
  if (a.form) {
    const f = a.form;
    const bits = [f.introTitle ? "custom intro" : "", f.extraFields?.length ? `asks ${f.extraFields.map((x) => ({ CITY: "city", POST_CODE: "PIN code", WHATSAPP_NUMBER: "WhatsApp number", COMPANY_NAME: "company name", JOB_TITLE: "job title" } as Record<string, string>)[x] ?? x.toLowerCase().replace(/_/g, " ")).join(", ")}` : "",
      f.questions?.length ? `${f.questions.length} own question${f.questions.length > 1 ? "s" : ""}` : "", f.askTimeline === false ? "no timeline question" : "",
      f.thanksButton === "call" ? "Call button after sending" : "", f.whatsappReply ? "instant WhatsApp reply" : ""].filter(Boolean);
    if (bits.length) out.push(`Lead form: ${bits.join(", ")}`);
  }
  return out;
}
