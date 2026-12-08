import { describe, it, expect } from "vitest";
import { compareMeta, type Expected, type ReadBack } from "../src/ads/meta-check";
import { metaFields } from "../src/campaigns/advanced";

const f = metaFields({ objective: "leads", ageMin: 30, ageMax: 50, genders: "women", advantageAudience: false }, false);
const e: Expected = {
  campaignObjective: f.campaignObjective, optimizationGoal: "LEAD_GENERATION", housing: false, targeting: f.targeting, adset: f.adset, lifetime: false,
  budgetPaise: 166700, endsAt: new Date("2026-12-11T12:00:00Z"), radiusKm: 10, cta: "BOOK_TRAVEL", leadForm: true,
  headline: "Your family next home is here", primaryText: "Book a site visit today", features: { image_touchups: { enroll_status: "OPT_OUT" } }, ownAudiences: 0,
};
const good: ReadBack = {
  campaign: { objective: "OUTCOME_LEADS", special_ad_categories: [] },
  adset: {
    optimization_goal: "LEAD_GENERATION", bid_strategy: "LOWEST_COST_WITHOUT_CAP", daily_budget: "166700", end_time: "2026-12-11T17:00:00+0530",
    targeting: { age_min: 30, age_max: 50, genders: [2], publisher_platforms: ["facebook", "instagram"], targeting_automation: { advantage_audience: 0 },
      geo_locations: { custom_locations: [{ radius: 10 }] } },
    learning_stage_info: { status: "LEARNING" },
  },
  ads: [{ creative: { call_to_action_type: "BOOK_TRAVEL", object_story_spec: { video_data: { title: "Your family next home is here", message: "Book a site visit today", call_to_action: { value: { lead_gen_form_id: "f1" } } } },
    degrees_of_freedom_spec: { creative_features_spec: { image_touchups: { enroll_status: "OPT_OUT" } } } } }],
};

describe("Check on Meta", () => {
  it("ticks every setting Meta has as chosen", () => {
    const rows = compareMeta(e, good);
    expect(rows.filter((r) => r.ok === false)).toEqual([]);
    expect(rows.find((r) => r.label === "Gender")).toMatchObject({ chose: "Women", meta: "Women", ok: true });
    expect(rows.find((r) => r.label === "Meta's learning")).toMatchObject({ meta: "Still learning", ok: null });
  });

  it("flags what Meta changed or dropped", () => {
    const bad: ReadBack = JSON.parse(JSON.stringify(good));
    bad.adset!.targeting.genders = undefined;
    bad.adset!.daily_budget = "100000";
    bad.ads[0].creative!.call_to_action_type = "LEARN_MORE";
    bad.ads[0].creative!.object_story_spec!.video_data.message = "Your family next home is here (copy)";
    const wrong = compareMeta(e, bad).filter((r) => r.ok === false).map((r) => r.label);
    expect(wrong).toEqual(["Gender", "Budget per day", "Button", "Main text"]);
  });

  it("doesn't mark ages under housing rules, which Meta fixes", () => {
    const rows = compareMeta({ ...e, housing: true }, { ...good, campaign: { objective: "OUTCOME_LEADS", special_ad_categories: ["HOUSING"] } });
    expect(rows.find((r) => r.label === "Ages")?.ok).toBeNull();
    expect(rows.find((r) => r.label === "Gender")).toBeUndefined();
    expect(rows.find((r) => r.label === "Housing rules")?.ok).toBe(true);
  });
});
