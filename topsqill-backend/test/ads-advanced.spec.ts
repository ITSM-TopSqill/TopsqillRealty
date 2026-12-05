import { describe, it, expect, beforeEach, vi } from "vitest";
import { metaLaunch, setMetaRetryDelays } from "../src/ads/meta";
import { sanitizeAdvanced, metaFields, describeAdvanced } from "../src/campaigns/advanced";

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

  it("higher-intent form and quality leads", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { leadForm: "intent", optimizeFor: "quality_leads" } });
    expect(find("222/leadgen_forms").body.is_optimized_for_quality).toBe(true);
    expect(find("act_111/adsets").body.optimization_goal).toBe("QUALITY_LEAD");
  });

  it("the member's own audience becomes firm limits with Advantage+ audience off", async () => {
    await metaLaunch(ctx, { ...ad, advanced: { ageMin: 30, ageMax: 50, genders: "women", interests: [{ id: "6003107902433", name: "Baking" }] } });
    const t = find("act_111/adsets").body.targeting;
    expect(t).toMatchObject({ age_min: 30, age_max: 50, genders: [2], targeting_automation: { advantage_audience: 0 } });
    expect(t.flexible_spec).toEqual([{ interests: [{ id: "6003107902433", name: "Baking" }] }]);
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
  it("summarises in plain words", () => {
    expect(describeAdvanced({ objective: "traffic", ageMin: 25, ageMax: 65, bidStrategy: "cost_cap", costCapInr: 90 }))
      .toEqual(["Goal: visits to the listing page", "Ages 25–65+", "Cost cap ₹90 per result"]);
  });
});
