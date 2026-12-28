import { describe, it, expect, beforeEach, vi } from "vitest";
import { metaLaunch, metaCleanupPartial, setMetaRetryDelays, setMetaVideoWait, ctaType, metaAdStates, metaUpdateAdText, withNewText } from "../src/ads/meta";
import { sanitizeAdvanced, metaFields, describeAdvanced, objectiveForGoal, effectiveAdvanced } from "../src/campaigns/advanced";
import { formAnswersNote, currentDeliveries } from "../src/ads/ads.service";
import { textVersions, adName, liveTexts } from "../src/ads/runner";
import { creativeFeatures } from "../src/campaigns/advanced";

type Call = { url: string; body: any };
let calls: Call[] = [];
let n = 0;
beforeEach(() => {
  calls = []; n = 0; setMetaRetryDelays([0, 0]);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "page-token" }));
    return new Response(JSON.stringify({ id: `id${++n}` }));
  });
});

const ctx = { token: "t", version: "v25.0", adAccountId: "111", pageId: "222", housing: false };
const ad = {
  name: "Black Forest cake", link: "https://x/business-listings/b1?ad=c1", privacyUrl: "https://x/privacy", headline: "h", primaryText: "p", description: "d",
  pictures: ["https://cdn/x.jpg"], video: null, place: { lat: 28.4, lng: 77.5, city: "Noida", radiusKm: 10 },
  dailyBudgetPaise: 200000, endsAt: new Date(Date.now() + 10 * 86400e3), purpose: "sale" as const, property: false,
};
const find = (end: string) => calls.find((c) => c.url.endsWith(end))!;

describe("sanitizeAdvanced", () => {
  it("keeps valid values, clamps ages and drops unknown placements", () => {
    const a = sanitizeAdvanced({ objective: "traffic", ageMin: 12, ageMax: 99, genders: "women", placements: { facebook: ["feed", "bogus"], instagram: ["explore", "story"] }, junk: 1 });
    expect(a).toEqual({ objective: "traffic", ageMin: 18, ageMax: 65, genders: "women", placements: { facebook: ["feed"], instagram: ["story"] } });
  });
  it("refuses combinations Meta would reject", () => {
    expect(() => sanitizeAdvanced({ ageMin: 40, ageMax: 30 })).toThrow(/youngest/);
    expect(() => sanitizeAdvanced({ bidStrategy: "cost_cap" })).toThrow(/most you'll pay/);
    expect(() => sanitizeAdvanced({ placements: { facebook: [], instagram: [] } })).toThrow(/at least one placement/);
  });
  it("only accepts numeric interest ids", () => {
    expect(sanitizeAdvanced({ interests: [{ id: "6003107902433", name: "Baking" }, { id: "x'; drop", name: "bad" }] }).interests).toEqual([{ id: "6003107902433", name: "Baking" }]);
  });
});

describe("metaFields defaults", () => {
  it("with no settings, is exactly what every campaign launched with before", () => {
    const f = metaFields(null, false);
    expect(f.campaignObjective).toBe("OUTCOME_LEADS");
    expect(f.adset).toEqual({ optimization_goal: "LEAD_GENERATION", billing_event: "IMPRESSIONS", destination_type: "ON_AD", bid_strategy: "LOWEST_COST_WITHOUT_CAP" });
    expect(f.targeting).toEqual({ age_min: 25, publisher_platforms: ["facebook", "instagram"], targeting_automation: { advantage_audience: 1 } });
  });
});

describe("city targeting and failed launches", () => {
  it("keeps a city radius inside Meta's 17-80 km", async () => {
    calls = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("adgeolocation")) return new Response(JSON.stringify({ data: [{ key: "1035921", name: "Mumbai", type: "city" }] }));
      if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "page-token" }));
      return new Response(JSON.stringify({ id: `id${++n}` }));
    });
    await metaLaunch(ctx, { ...ad, place: { lat: null, lng: null, city: "Mumbai", radiusKm: 10 } });
    const adset = calls.find((c) => c.url.includes("/adsets"))!;
    const t = typeof adset.body.targeting === "string" ? JSON.parse(adset.body.targeting) : adset.body.targeting;
    expect(t.geo_locations.cities[0].radius).toBe(17);
  });
  it("leaves out extra places inside the city and keeps ones outside it", async () => {
    calls = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("adgeolocationmeta")) return new Response(JSON.stringify({ data: { cities: { "1035921": { latitude: 18.975, longitude: 72.826 } } } }));
      if (u.includes("adgeolocation")) return new Response(JSON.stringify({ data: [{ key: "1035921", name: "Mumbai", type: "city" }] }));
      if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "page-token" }));
      return new Response(JSON.stringify({ id: `id${++n}` }));
    });
    await metaLaunch(ctx, { ...ad, place: { lat: null, lng: null, city: "Mumbai", radiusKm: 10 },
      extraPlaces: [{ lat: 19.136, lng: 72.829, radiusKm: 4 }, { lat: 18.52, lng: 73.856, radiusKm: 10 }] });
    const adset = calls.find((c) => c.url.includes("/adsets"))!;
    const t = typeof adset.body.targeting === "string" ? JSON.parse(adset.body.targeting) : adset.body.targeting;
    expect(t.geo_locations.custom_locations).toEqual([{ latitude: 18.52, longitude: 73.856, radius: 10, distance_unit: "kilometer" }]);
  });
  it("tries again without the extra places when Meta says they conflict", async () => {
    calls = [];
    let tries = 0;
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("adgeolocation")) return new Response(JSON.stringify({ data: [{ key: "1035921", name: "Mumbai", type: "city" }] }));
      if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "page-token" }));
      if (u.includes("/adsets") && tries++ === 0) return new Response(JSON.stringify({ error: { message: "Invalid parameter", error_user_msg: "Remove a conflicting location to continue.", code: 100 } }), { status: 400 });
      return new Response(JSON.stringify({ id: `id${++n}` }));
    });
    await metaLaunch(ctx, { ...ad, place: { lat: null, lng: null, city: "Mumbai", radiusKm: 10 }, extraPlaces: [{ lat: 19.136, lng: 72.829, radiusKm: 4 }] });
    const sets = calls.filter((c) => c.url.includes("/adsets"));
    expect(sets).toHaveLength(2);
    const t = typeof sets[1].body.targeting === "string" ? JSON.parse(sets[1].body.targeting) : sets[1].body.targeting;
    expect(t.geo_locations.custom_locations).toBeUndefined();
    expect(t.geo_locations.cities[0].key).toBe("1035921");
  });
  it("removes the half-built campaign and archives the form", async () => {
    calls = [];
    const del: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "DELETE") del.push(u);
      calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "page-token" }));
      return new Response(JSON.stringify({ success: true }));
    });
    await metaCleanupPartial(ctx, { formId: "f1", campaignId: "c9" });
    expect(del.some((u) => u.includes("/c9"))).toBe(true);
    expect(calls.find((c) => c.url.includes("/f1"))?.body).toMatchObject({ status: "ARCHIVED" });
  });
});

describe("thank-you page call button", () => {
  it("sends the full +91 number with the ISO country code", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { form: { thanksButton: "call", phone: "+919876543210" } } });
    const form = calls.find((c) => c.url.includes("leadgen_forms"))!;
    const ty = typeof form.body.thank_you_page === "string" ? JSON.parse(form.body.thank_you_page) : form.body.thank_you_page;
    expect(ty).toMatchObject({ button_type: "CALL_BUSINESS", business_phone_number: "+919876543210", country_code: "IN" });
  });
});

describe("currentDeliveries", () => {
  it("hides failed attempts once one worked, and keeps only the latest failure otherwise", () => {
    const rows = [{ platform: "meta", status: "failed", e: 1 }, { platform: "meta", status: "failed", e: 2 }, { platform: "meta", status: "live", e: 3 },
      { platform: "google", status: "failed", e: 4 }, { platform: "google", status: "failed", e: 5 }];
    expect(currentDeliveries(rows).map((r) => r.e)).toEqual([3, 5]);
  });
});

describe("goal decides what the ads do", () => {
  it("maps each goal members can pick to enquiries, visits or reach", () => {
    for (const g of ["Lead generation", "Messages", "Calls", "Appointment bookings", "Event registrations", "Subscriptions", "Qualified buyers", "", null]) expect(objectiveForGoal(g), String(g)).toBe("leads");
    for (const g of ["Store visits", "Traffic", "Website conversions", "Sales", "Purchases", "App installations"]) expect(objectiveForGoal(g), g).toBe("traffic");
    for (const g of ["Reach", "Engagement", "App engagement"]) expect(objectiveForGoal(g), g).toBe("awareness");
  });
  it("the member's own choice in Advanced settings wins", () => {
    expect(effectiveAdvanced({ objective: "leads" }, "Store visits").objective).toBe("leads");
    expect(effectiveAdvanced(null, "Store visits").objective).toBe("traffic");
    expect(metaFields(effectiveAdvanced(null, "Store visits"), false).campaignObjective).toBe("OUTCOME_TRAFFIC");
  });
});

describe("test launches", () => {
  it("build everything on Meta but never switch anything on", async () => {
    await metaLaunch({ ...ctx, testLaunch: true }, ad);
    expect(calls.some((c) => c.url.includes("/adsets"))).toBe(true);
    expect(calls.some((c) => c.body?.status === "ACTIVE")).toBe(false);
    calls = [];
    await metaLaunch(ctx, ad);
    expect(calls.filter((c) => c.body?.status === "ACTIVE").length).toBeGreaterThan(0);
  });
});

describe("meta launch with advanced settings", () => {
  it("a visits campaign has no lead form and its button opens the page", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { objective: "traffic" } });
    expect(calls.some((c) => c.url.includes("leadgen_forms"))).toBe(false);
    expect(find("act_111/campaigns").body.objective).toBe("OUTCOME_TRAFFIC");
    const adset = find("act_111/adsets").body;
    expect(adset).toMatchObject({ optimization_goal: "LINK_CLICKS", destination_type: "WEBSITE" });
    expect(adset.promoted_object).toBeUndefined();
    expect(find("act_111/adcreatives").body.object_story_spec.link_data.call_to_action.value).toEqual({ link: ad.link });
  });

  it("a reach campaign optimises for reach", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { objective: "awareness" } });
    expect(find("act_111/campaigns").body.objective).toBe("OUTCOME_AWARENESS");
    expect(find("act_111/adsets").body).toMatchObject({ optimization_goal: "REACH", billing_event: "IMPRESSIONS" });
  });

  it("higher-intent form and quality leads (with the CRM dataset set)", async () => {
    await metaLaunch({ ...ctx, crmDatasetId: "999" }, { ...ad, advanced: { leadForm: "intent", optimizeFor: "quality_leads" } });
    expect(find("222/leadgen_forms").body.is_optimized_for_quality).toBe(true);
    expect(find("act_111/adsets").body.optimization_goal).toBe("QUALITY_LEAD");
  });

  it("quality leads without a CRM dataset optimise for leads", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { leadForm: "intent", optimizeFor: "quality_leads" } });
    expect(find("act_111/adsets").body.optimization_goal).toBe("LEAD_GENERATION");
  });

  it("the member's own audience becomes firm limits with Advantage+ audience off", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { ageMin: 30, ageMax: 50, genders: "women", interests: [{ id: "6003107902433", name: "Baking" }] } });
    const t = find("act_111/adsets").body.targeting;
    expect(t).toMatchObject({ age_min: 30, age_max: 50, genders: [2], targeting_automation: { advantage_audience: 0 } });
    expect(t.flexible_spec).toEqual([{ interests: [{ id: "6003107902433", name: "Baking" }] }]);
  });

  it("with Advantage+ ticked, their ages and interests become suggestions Meta may go beyond", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { ageMin: 30, ageMax: 50, genders: "women", interests: [{ id: "6003107902433", name: "Baking" }], advantageAudience: true } });
    const t = find("act_111/adsets").body.targeting;
    expect(t).toMatchObject({ age_min: 25, age_range: [30, 50], targeting_automation: { advantage_audience: 1 } });
    expect(t.age_max).toBeUndefined();
    expect(t.genders).toBeUndefined();
    expect(t.flexible_spec).toEqual([{ interests: [{ id: "6003107902433", name: "Baking" }] }]);
    expect(describeAdvanced({ interests: [{ id: "1", name: "x" }], advantageAudience: true })).toContain("Meta may reach beyond these ages and interests (Advantage+ audience)");
  });

  it("interests alone with Advantage+ ticked keep a plain age floor", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { interests: [{ id: "6003107902433", name: "Baking" }], advantageAudience: true } });
    const t = find("act_111/adsets").body.targeting;
    expect(t).toMatchObject({ age_min: 18, targeting_automation: { advantage_audience: 1 } });
    expect(t.age_range).toBeUndefined();
  });

  it("manual placements and a cost cap in paise", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { placements: { facebook: [], instagram: ["story", "reels"] }, bidStrategy: "cost_cap", costCapInr: 150 } });
    const a = find("act_111/adsets").body;
    expect(a.targeting).toMatchObject({ publisher_platforms: ["instagram"], instagram_positions: ["story", "reels"] });
    expect(a.targeting.facebook_positions).toBeUndefined();
    expect(a).toMatchObject({ bid_strategy: "COST_CAP", bid_amount: 15000 });
  });

  it("under the housing category, age and gender are left to Meta's fixed rules", async () => {
    await metaLaunch({ ...ctx, housing: true }, { ...ad, property: true, advanced: { ageMin: 30, genders: "men", interests: [{ id: "6003107902433", name: "Real estate" }] } });
    const t = find("act_111/adsets").body.targeting;
    expect(t.age_min).toBeUndefined();
    expect(t.genders).toBeUndefined();
    expect(t.flexible_spec).toBeDefined();
  });
});

describe("describeAdvanced", () => {
  it("says leads, not quality leads, until lead feedback to Meta is set up", () => {
    expect(describeAdvanced({ optimizeFor: "quality_leads" }, { qualityLeads: false })[0]).toMatch(/^Optimised for leads/);
    expect(describeAdvanced({ optimizeFor: "quality_leads" })).toContain("Optimised for quality leads");
  });
  it("summarises in plain words", () => {
    expect(describeAdvanced({ objective: "traffic", ageMin: 25, ageMax: 65, bidStrategy: "cost_cap", costCapInr: 90 }))
      .toEqual(["Goal: visits to the listing page", "Ages 25–65+", "Cost cap ₹90 per result"]);
  });
});

describe("budget, schedule, languages, frequency", () => {
  it("a schedule needs a lifetime budget and sensible hours", () => {
    expect(() => sanitizeAdvanced({ schedule: { days: [1], fromHour: 9, toHour: 18 } })).toThrow(/lifetime/);
    expect(() => sanitizeAdvanced({ budgetType: "lifetime", schedule: { days: [1], fromHour: 18, toHour: 9 } })).toThrow(/end after/);
    expect(() => sanitizeAdvanced({ budgetType: "lifetime", schedule: { days: [], fromHour: 9, toHour: 18 } })).toThrow(/at least one day/);
  });
  it("a start date in the past means start now; too far ahead is refused", () => {
    expect(sanitizeAdvanced({ startDate: "2020-01-01" }).startDate).toBeUndefined();
    expect(() => sanitizeAdvanced({ startDate: "2099-01-01" })).toThrow(/next year/);
  });

  it("lifetime budget with hours becomes lifetime_budget + day parting", async () => {
    await metaLaunch(ctx, { ...ad, totalBudgetPaise: 500000, advanced: { budgetType: "lifetime", schedule: { days: [1, 2], fromHour: 9, toHour: 21 }, languages: [{ key: 46, name: "Hindi" }] } });
    const a = find("act_111/adsets").body;
    expect(a.lifetime_budget).toBe(500000);
    expect(a.daily_budget).toBeUndefined();
    expect(a.pacing_type).toEqual(["day_parting"]);
    expect(a.adset_schedule).toEqual([{ start_minute: 540, end_minute: 1260, days: [1, 2], timezone_type: "ADVERTISER" }]);
    expect(a.targeting.locales).toEqual([46]);
  });

  it("frequency cap only on reach campaigns", () => {
    expect(metaFields({ objective: "awareness", frequencyCap: { times: 2, days: 7 } }, false).adset.frequency_control_specs)
      .toEqual([{ event: "IMPRESSIONS", interval_days: 7, max_frequency: 2 }]);
    expect(metaFields({ objective: "leads", frequencyCap: { times: 2, days: 7 } }, false).adset.frequency_control_specs).toBeUndefined();
  });
});

describe("the member's own lead form", () => {
  it("validates questions and the call button", () => {
    expect(() => sanitizeAdvanced({ form: { questions: [{ label: "Flavour?", options: ["Chocolate"] }] } })).toThrow(/two choices/);
    expect(() => sanitizeAdvanced({ form: { thanksButton: "call", phone: "12" } })).toThrow(/phone number/);
    expect(sanitizeAdvanced({ form: { thanksButton: "call", phone: "98765 43210" } }).form).toEqual({ thanksButton: "call", phone: "+919876543210" });
  });

  it("builds intro, extra fields, own questions and the thank-you screen", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { form: {
      introTitle: "Fresh cakes", introText: "We bake to order.", askTimeline: false, extraFields: ["CITY", "WHATSAPP_NUMBER"],
      questions: [{ label: "Which flavour?", options: ["Chocolate", "Vanilla"] }, { label: "Any message on the cake?" }],
      thanksTitle: "Got it!", thanksButton: "call", phone: "+919876543210",
    } } });
    const f = find("222/leadgen_forms").body;
    expect(f.questions).toEqual([
      { type: "FULL_NAME" }, { type: "PHONE" }, { type: "EMAIL" }, { type: "CITY" }, { type: "WHATSAPP_NUMBER" },
      { type: "CUSTOM", key: "q1", label: "Which flavour?", options: [{ key: "q1_1", value: "Chocolate" }, { key: "q1_2", value: "Vanilla" }] },
      { type: "CUSTOM", key: "q2", label: "Any message on the cake?" },
    ]);
    expect(f.context_card).toMatchObject({ title: "Fresh cakes", content: ["We bake to order."], style: "PARAGRAPH_STYLE" });
    expect(f.thank_you_page).toMatchObject({ title: "Got it!", button_type: "CALL_BUSINESS", business_phone_number: "+919876543210", country_code: "IN" });
  });

  it("asks for WhatsApp consent when the instant reply is on", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { form: { askTimeline: false, whatsappReply: "lead_welcome" } } });
    const f = find("222/leadgen_forms").body;
    expect(f.questions.at(-1)).toEqual({ type: "CUSTOM", key: "whatsapp_ok", label: "Can we send you the details on WhatsApp?",
      options: [{ key: "yes", value: "Yes, on WhatsApp" }, { key: "no", value: "No, just call me" }] });
  });

  it("keeps the old form when nothing is set", async () => {
    await metaLaunch(ctx, ad);
    const f = find("222/leadgen_forms").body;
    expect(f.questions.map((q: any) => q.key ?? q.type)).toEqual(["FULL_NAME", "PHONE", "EMAIL", "timeline"]);
    expect(f.context_card).toBeUndefined();
    expect(f.thank_you_page.button_type).toBe("VIEW_WEBSITE");
  });

  it("turns answers into a readable note on the lead", () => {
    const note = formAnswersNote({ q1: "q1_2", q2: "Happy birthday Asha", whatsapp_number: "+919876543210" },
      { form: { questions: [{ label: "Which flavour?", options: ["Chocolate", "Vanilla"] }, { label: "Message on the cake?" }] } });
    expect(note).toBe("From the ad form:\nWhich flavour?: Vanilla\nMessage on the cake?: Happy birthday Asha\nWhatsApp: +919876543210");
  });
});

describe("text versions and Meta AI touch-ups", () => {
  it("pairs headlines and texts into up to 5 distinct versions", () => {
    expect(textVersions({ headlines: ["A", "B", "C"], primaryTexts: ["x", "y"] })).toEqual([
      { headline: "A", primaryText: "x" }, { headline: "B", primaryText: "y" }, { headline: "C", primaryText: "x" },
    ]);
    expect(textVersions({ headlines: ["A"], primaryTexts: ["x"] })).toHaveLength(1);
    expect(textVersions({ headlines: ["1", "2", "3", "4", "5", "6"], primaryTexts: ["x"] })).toHaveLength(5);
  });

  it("each version becomes its own creative and ad in the one ad set, all switched on", async () => {
    await metaLaunch(ctx, { ...ad, variants: [{ headline: "H2", primaryText: "T2" }, { headline: "H3", primaryText: "T3" }] });
    const creatives = calls.filter((c) => c.url.endsWith("act_111/adcreatives"));
    expect(creatives.map((c) => c.body.object_story_spec.link_data.name)).toEqual(["h", "H2", "H3"]);
    const ads = calls.filter((c) => c.url.endsWith("act_111/ads"));
    expect(ads.map((c) => c.body.name)).toEqual(["Black Forest cake · version 1", "Black Forest cake · version 2", "Black Forest cake · version 3"]);
    expect(calls.filter((c) => c.body?.status === "ACTIVE")).toHaveLength(5);    // 3 ads + ad set + campaign
    expect(calls.filter((c) => c.url.endsWith("act_111/adsets"))).toHaveLength(1);
  });

  it("without versions, the single ad keeps its old name", async () => {
    await metaLaunch(ctx, ad);
    expect(calls.filter((c) => c.url.endsWith("act_111/ads")).map((c) => c.body.name)).toEqual(["Black Forest cake · ad"]);
    expect(find("act_111/adcreatives").body.degrees_of_freedom_spec).toBeUndefined();
  });

  it("sends the member's touch-up choices as opt in / opt out", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { enhancements: { touchups: true, animation: false } } });
    expect(find("act_111/adcreatives").body.degrees_of_freedom_spec).toEqual({ creative_features_spec: {
      image_touchups: { enroll_status: "OPT_IN" }, image_brightness_and_contrast: { enroll_status: "OPT_IN" }, image_animation: { enroll_status: "OPT_OUT" },
    } });
    expect(creativeFeatures({})).toBeNull();
    expect(sanitizeAdvanced({ enhancements: { touchups: true, image_background_gen: true } }).enhancements).toEqual({ touchups: true });
  });
});

describe("video ads", () => {
  const spec = () => calls.find((c) => c.url.endsWith("act_111/adcreatives"))!.body.object_story_spec;
  it("a video with no photo uses Meta's own frame as its cover, once Meta has processed it", async () => {
    setMetaVideoWait(0);
    let polls = 0;
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "page-token" }));
      if (u.includes("/vid1?fields=status")) return new Response(JSON.stringify({ status: { video_status: ++polls < 2 ? "processing" : "ready" } }));
      if (u.includes("/vid1/thumbnails")) return new Response(JSON.stringify({ data: [{ uri: "https://fb/a.jpg" }, { uri: "https://fb/b.jpg", is_preferred: true }] }));
      if (u.endsWith("/advideos")) return new Response(JSON.stringify({ id: "vid1" }));
      return new Response(JSON.stringify({ id: `id${++n}` }));
    });
    await metaLaunch(ctx, { ...ad, pictures: [], video: { url: "https://cdn/v.mp4", thumbnail: "" } });
    expect(polls).toBe(2);
    expect(spec().video_data).toMatchObject({ video_id: "vid1", image_url: "https://fb/b.jpg" });
  });
  it("a video with a photo uses the photo, without waiting on Meta", async () => {
    await metaLaunch(ctx, { ...ad, video: { url: "https://cdn/v.mp4", thumbnail: "https://cdn/x.jpg" } });
    expect(calls.some((c) => c.url.includes("fields=status"))).toBe(false);
    expect(spec().video_data.image_url).toBe("https://cdn/x.jpg");
  });
});

describe("ad buttons", () => {
  it("lead-form ads only get buttons Meta allows on them", () => {
    expect(ctaType("Book a site visit", true)).toBe("BOOK_TRAVEL");
    expect(ctaType("Call now", true)).toBe("LEARN_MORE");
    expect(ctaType("Get the price sheet", true)).toBe("GET_QUOTE");
    expect(ctaType("Order now", true)).toBe("LEARN_MORE");
    expect(ctaType("Book a site visit", false)).toBe("REQUEST_TIME");
  });
  it("a lead ad with 'Book a site visit' goes out as Book now", async () => {
    await metaLaunch(ctx, { ...ad, ctaLabel: "Book a site visit" });
    const spec = calls.find((c) => c.url.endsWith("act_111/adcreatives"))!.body.object_story_spec;
    expect(spec.link_data.call_to_action.type).toBe("BOOK_TRAVEL");
  });
  it("if Meta still refuses the button, the ad goes out with Learn more", async () => {
    let tries = 0;
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "page-token" }));
      if (u.endsWith("/adcreatives") && tries++ === 0) return new Response(JSON.stringify({ error: { message: "Invalid value field lead_gen_form_id for CTA type: BOOK_TRAVEL.", code: 100 } }), { status: 400 });
      return new Response(JSON.stringify({ id: `id${++n}` }));
    });
    await metaLaunch(ctx, { ...ad, ctaLabel: "Book a site visit" });
    const made = calls.filter((c) => c.url.endsWith("/adcreatives"));
    expect(made).toHaveLength(2);
    expect(made[1].body.object_story_spec.link_data.call_to_action.type).toBe("LEARN_MORE");
  });
});

describe("Meta's own state of the ads", () => {
  it("reads each ad set and ad with its issues and review notes", async () => {
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const u = String(url);
      if (u.includes("/c1/adsets")) return new Response(JSON.stringify({ data: [{ name: "audience", effective_status: "ACTIVE" }] }));
      if (u.includes("/c1/ads")) return new Response(JSON.stringify({ data: [{ name: "ad", effective_status: "DISAPPROVED", issues_info: [{ error_summary: "Ad rejected" }], ad_review_feedback: { global: { "Housing": "Missing special ad category" } } }] }));
      return new Response("{}");
    });
    expect(await metaAdStates(ctx, "c1")).toEqual([
      { name: "Ad set: audience", status: "ACTIVE", issues: [] },
      { name: "Ad: ad", status: "DISAPPROVED", issues: ["Ad rejected", "Missing special ad category"] },
    ]);
  });
});

describe("why Meta isn't showing an ad", () => {
  it("reports a failed delivery check, such as the account's spending limit", async () => {
    vi.stubGlobal("fetch", async (url: string | URL) => String(url).includes("/c1/ads?")
      ? new Response(JSON.stringify({ data: [{ name: "ad", effective_status: "ACTIVE", failed_delivery_checks: [
          { check_name: "spending_limit_reached", summary: "Spending limit reached." },
          { check_name: "something_else", summary: "Audience too small." }] }] }))
      : new Response(JSON.stringify(String(url).includes("/act_") ? { spend_cap: "1186716", amount_spent: "1186716" } : { data: [] })));
    const [state] = await metaAdStates(ctx, "c1");
    expect(state.blocked).toEqual([{ code: "spending_limit_reached", text: "Spending limit reached." }, { code: "something_else", text: "Audience too small." }]);
    expect(state.account).toEqual({ limitPaise: 1186716, usedPaise: 1186716 });
  });
});

describe("ad text never shows Topsqill's campaign-name suffixes", () => {
  it("drops (copy) and the goal suffix", () => {
    expect(adName("Your family next home is here (copy)")).toBe("Your family next home is here");
    expect(adName("Black Forest Celebration Cake (1.5 kg) | Store visits (copy)")).toBe("Black Forest Celebration Cake (1.5 kg)");
    expect(adName("Plain name")).toBe("Plain name");
  });
});

describe("new text on a running ad", () => {
  it("changes only the text of a video, carousel or photo story", () => {
    const cta = { type: "SIGN_UP", value: { lead_gen_form_id: "f1" } };
    expect(withNewText({ page_id: "p", video_data: { video_id: "v", image_url: "i", message: "old", title: "old h", call_to_action: cta } }, "H", "T"))
      .toEqual({ page_id: "p", video_data: { video_id: "v", image_url: "i", message: "T", title: "H", call_to_action: cta } });
    const car = withNewText({ link_data: { message: "old", child_attachments: [{ name: "a", picture: "1" }, { name: "b", picture: "2" }] } }, "A long headline that goes past forty characters", "T");
    expect(car.link_data.message).toBe("T");
    expect(car.link_data.child_attachments.map((c: any) => [c.name, c.picture])).toEqual([["A long headline that goes past forty characters", "1"], ["A long headline that goes past forty cha", "2"]]);
    expect(withNewText({ link_data: { message: "old", name: "old", picture: "x" } }, "H", "T").link_data).toEqual({ message: "T", name: "H", picture: "x" });
    expect(withNewText({ video_data: { video_id: "v", image_url: "i", image_hash: "h" } }, "H", "T").video_data.image_hash).toBeUndefined();
    expect(withNewText({ link_data: { picture: "x", image_hash: "h" } }, "H", "T").link_data.image_hash).toBeUndefined();
  });

  it("copies the creative with new text and points the ad at it", async () => {
    const spec = { page_id: "222", video_data: { video_id: "v1", image_url: "i", message: "Your family next home is here (copy)", title: "Your family next home is here", call_to_action: { type: "BOOK_TRAVEL" } } };
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("/ad1?")) return new Response(JSON.stringify({ name: "x · ad", creative: { id: "cr1", name: "x · creative", object_story_spec: spec, degrees_of_freedom_spec: { bad: true } } }));
      if (u.endsWith("/adcreatives") && calls.filter((c) => c.url.endsWith("/adcreatives")).length === 1) return new Response(JSON.stringify({ error: { message: "Invalid parameter" } }), { status: 400 });
      return new Response(JSON.stringify({ id: "cr2" }));
    });
    expect(await metaUpdateAdText(ctx, "ad1", { headline: "Your family next home is here", primaryText: "Book a site visit today" })).toBe("cr2");
    const made = calls.filter((c) => c.url.endsWith("act_111/adcreatives"));
    expect(made).toHaveLength(2);
    expect(made[1].body.degrees_of_freedom_spec).toBeUndefined();
    expect(made[1].body.object_story_spec.video_data).toMatchObject({ video_id: "v1", message: "Book a site visit today", call_to_action: { type: "BOOK_TRAVEL" } });
    expect(calls.at(-1)).toMatchObject({ url: expect.stringMatching(/\/ad1$/), body: { creative: { creative_id: "cr2" } } });
  });

  it("uses the headline when there's no text, never the campaign name", () => {
    expect(liveTexts("Your family next home is here (copy)", { headlines: ["Your family next home is here"], primaryTexts: [] }))
      .toEqual([{ headline: "Your family next home is here", primaryText: "Your family next home is here" }]);
    expect(liveTexts("x", { headlines: ["A", "B"], primaryTexts: ["1", "2"] }).map((t) => t.primaryText)).toEqual(["1", "2"]);
  });
});

describe("ad buttons are Meta's own", () => {
  it("offers only lead-form buttons on enquiry ads, the industry's first", async () => {
    const { buttonsFor, buttonLabel } = await import("../src/ads/buttons");
    expect(buttonsFor(true, "Book a site visit")).toEqual(["Book now", "Learn more", "Get quote", "Apply now", "Sign up", "Get offer", "Subscribe", "Download"]);
    expect(buttonsFor(false, "Shop now")[0]).toBe("Shop now");
    expect(buttonsFor(false)).toContain("Request time");
    expect(buttonLabel("Book a site visit", false)).toBe("Request time");
    expect(buttonLabel("WhatsApp us", true)).toBe("Learn more");
    expect(buttonLabel("Check eligibility", true)).toBe("Apply now");
  });
  it("maps every offered button to a type Meta takes", () => {
    for (const l of ["Book now", "Get quote", "Sign up", "Download"]) expect(ctaType(l, true)).not.toBe("LEARN_MORE");
    expect(ctaType("Shop now", false)).toBe("SHOP_NOW");
    expect(ctaType("Shop now", true)).toBe("LEARN_MORE");
    expect(ctaType("Call now", false)).toBe("CONTACT_US");
  });
});
