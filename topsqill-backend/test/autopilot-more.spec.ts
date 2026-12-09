import { describe, it, expect } from "vitest";
import { staleReason, costCapStep, deadAgeStep } from "../src/ads/autopilot";
import { adviceFor, seasonNow, type AdviceInput } from "../src/ads/advice";
import { hourLabel } from "../src/ads/meta";

describe("stale ads", () => {
  it("spots repeat views or falling taps", () => {
    expect(staleReason({ impressions: 4000, reach: 1000, days: [] })).toContain("4.0 times");
    expect(staleReason({ impressions: 2000, reach: 500, days: [] })).toBeNull();
    const d = (im: number, cl: number) => ({ impressions: im, clicks: cl });
    expect(staleReason({ impressions: 6000, reach: 5000, days: [d(400, 12), d(400, 12), d(400, 12), d(400, 6), d(400, 6), d(400, 6)] })).toContain("taps fell");
    expect(staleReason({ impressions: 6000, reach: 5000, days: [d(400, 12), d(400, 12), d(400, 12), d(400, 11), d(400, 11), d(400, 11)] })).toBeNull();
  });
});

describe("cost cap", () => {
  const last3 = [{ spendPaise: 60000, leads: 1 }, { spendPaise: 60000, leads: 1 }, { spendPaise: 60000, leads: 1 }];
  it("caps at 1.2x the usual once recent leads cost much more, after 20 leads", () => {
    expect(costCapStep({ leads: 20, spendPaise: 600000, last3, objective: "leads" })).toMatchObject({ bidPaise: 36000 });
    expect(costCapStep({ leads: 19, spendPaise: 600000, last3, objective: "leads" })).toBeNull();
    expect(costCapStep({ leads: 20, spendPaise: 600000, last3, objective: "leads", bidStrategy: "COST_CAP" })).toBeNull();
    expect(costCapStep({ leads: 20, spendPaise: 1200000, last3, objective: "leads" })).toBeNull();
  });
});

describe("dead age groups", () => {
  const t = { age_min: 18, age_max: 65, targeting_automation: { advantage_audience: 0 } };
  const ages = [{ value: "18-24", spendPaise: 80000, leads: 0 }, { value: "25-34", spendPaise: 100000, leads: 4 }, { value: "35-44", spendPaise: 90000, leads: 3 }];
  it("drops the youngest group when it only costs money", () => {
    expect(deadAgeStep({ ages, targetCplPaise: 30000, targeting: t, housing: false })).toMatchObject({ kind: "drop_age_group", advanced: { ageMin: 25 } });
  });
  it("leaves ages alone with Meta finding more people, under housing rules, or with too few leads", () => {
    expect(deadAgeStep({ ages, targetCplPaise: 30000, targeting: { ...t, targeting_automation: { advantage_audience: 1 } }, housing: false })).toBeNull();
    expect(deadAgeStep({ ages, targetCplPaise: 30000, targeting: t, housing: true })).toBeNull();
    expect(deadAgeStep({ ages: ages.map((a) => ({ ...a, leads: Math.min(a.leads, 1) })), targetCplPaise: 30000, targeting: t, housing: false })).toBeNull();
  });
});

describe("advice", () => {
  const base: AdviceInput = { now: new Date("2026-12-09T06:00:00Z"), leads: 0, qualified: 0, formIntent: false, hours: [], days: [], impressions: 0, launchedAt: null,
    hasDropoffAudience: false, hasLeadForm: true, competitorNew7: 0, competitorPrev7: 0, property: true };
  it("suggests a higher-intent form, best hours and days, lookalike, warm audience, rivals", () => {
    const kinds = adviceFor({ ...base, leads: 120, qualified: 20,
      hours: [{ value: "7 pm", leads: 40 }, { value: "8 pm", leads: 30 }, { value: "9 pm", leads: 10 }, { value: "10 am", leads: 5 }, { value: "2 pm", leads: 35 }],
      days: [{ day: "2026-12-04", leads: 40 }, { day: "2026-12-05", leads: 40 }, { day: "2026-12-06", leads: 30 }, { day: "2026-12-08", leads: 10 }],
      impressions: 5000, launchedAt: new Date("2026-12-01T06:00:00Z"), competitorNew7: 9, competitorPrev7: 3 }).map((a) => a.kind);
    expect(kinds).toEqual(["advice_quality", "advice_hours", "advice_days", "advice_lookalike", "advice_warm", "advice_competitors"]);
  });
  it("flags rivals at 3+ new ads a week (hand-logged counts are smaller)", () => {
    expect(adviceFor({ ...base, competitorNew7: 3, competitorPrev7: 1 }).map((a) => a.kind)).toContain("advice_competitors");
    expect(adviceFor({ ...base, competitorNew7: 3, competitorPrev7: 3 }).map((a) => a.kind)).not.toContain("advice_competitors");
    expect(adviceFor({ ...base, competitorNew7: 2, competitorPrev7: 0 }).map((a) => a.kind)).not.toContain("advice_competitors");
  });
  it("knows the fixed-date seasons", () => {
    expect(seasonNow(new Date("2026-12-20T06:00:00Z"))?.key).toBe("year_end");
    expect(seasonNow(new Date("2027-03-20T06:00:00Z"))?.key).toBe("fy_end");
    expect(seasonNow(new Date("2027-06-01T06:00:00Z"))).toBeNull();
    expect(adviceFor({ ...base, now: new Date("2026-12-20T06:00:00Z") }).map((a) => a.kind)).toEqual(["advice_season_year_end_2026"]);
  });
  it("labels Meta's hours", () => {
    expect(hourLabel("19:00:00 - 19:59:59")).toBe("7 pm");
    expect(hourLabel("00:00:00 - 00:59:59")).toBe("12 am");
    expect(hourLabel("12:00:00 - 12:59:59")).toBe("12 pm");
  });
});

import { metaName } from "../src/ads/meta";
describe("Meta names", () => {
  it("cuts the campaign name, never the version label", () => {
    const n = metaName("x".repeat(150), "version 3");
    expect(n.length).toBeLessThanOrEqual(100);
    expect(n.endsWith(" · version 3")).toBe(true);
    expect(metaName("Short", "ad")).toBe("Short · ad");
  });
});
