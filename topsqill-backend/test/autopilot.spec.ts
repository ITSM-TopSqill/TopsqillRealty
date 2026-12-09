import { describe, it, expect } from "vitest";
import { nextRescueStep, budgetDrift, waitReason, type RescueInput } from "../src/ads/autopilot";

const DAY = 86_400_000;
const now = Date.parse("2026-12-12T06:00:00Z");
const base: RescueInput = {
  now, lastChangeAt: now - 4 * DAY, learning: "FAIL", adsActive: true, dailyTargetPaise: 166700, lastDaysSpendPaise: [12000, 30000],
  targeting: { age_min: 30, age_max: 50, genders: [2], targeting_automation: { advantage_audience: 0 }, flexible_spec: [{ interests: [{ id: "1", name: "Real estate" }] }],
    facebook_positions: ["feed"], publisher_platforms: ["facebook"], geo_locations: { cities: [{ key: "1", radius: 17 }] } },
  housing: false, ownAudience: false,
};

describe("learning protection", () => {
  it("waits 3 days after a change, and while Meta is learning unless stuck 5 days", () => {
    expect(waitReason({ now, lastChangeAt: now - 2 * DAY })).toBe("too soon after the last change");
    expect(waitReason({ now, lastChangeAt: now - 4 * DAY, learning: "LEARNING" })).toBe("Meta is still learning");
    expect(waitReason({ now, lastChangeAt: now - 6 * DAY, learning: "LEARNING" })).toBeNull();
    expect(nextRescueStep({ ...base, lastChangeAt: now - DAY })).toBeNull();
  });
});

describe("underspend rescue", () => {
  it("does nothing while the budget is spending, in review, or for the member's own audience", () => {
    expect(nextRescueStep({ ...base, lastDaysSpendPaise: [100000, 90000] })).toBeNull();
    expect(nextRescueStep({ ...base, adsActive: false })).toBeNull();
    expect(nextRescueStep({ ...base, ownAudience: true })).toBeNull();
    expect(nextRescueStep({ ...base, lastDaysSpendPaise: [1000] })).toBeNull();
  });

  it("widens one step at a time, in order", () => {
    expect(nextRescueStep({ ...base, bidStrategy: "COST_CAP", bidAmount: 40000 })).toMatchObject({ kind: "raise_cost_cap", body: { bid_amount: 50000 }, advanced: { costCapInr: 500 } });
    const s1 = nextRescueStep(base)!;
    expect(s1.kind).toBe("advantage_audience");
    expect(s1.body.targeting).toMatchObject({ targeting_automation: { advantage_audience: 1 }, age_min: 25, age_range: [30, 50] });
    expect((s1.body.targeting as any).genders).toBeUndefined();
    const s2 = nextRescueStep({ ...base, targeting: s1.body.targeting as any })!;
    expect(s2.kind).toBe("drop_interests");
    const s3 = nextRescueStep({ ...base, targeting: s2.body.targeting as any })!;
    expect(s3.kind).toBe("auto_placements");
    expect((s3.body.targeting as any).publisher_platforms).toEqual(["facebook", "instagram"]);
    const s4 = nextRescueStep({ ...base, targeting: s3.body.targeting as any })!;
    expect(s4).toMatchObject({ kind: "wider_area", radiusKm: 26 });
    expect(s4.note).toContain("17 km to 26 km");
    const far = { ...(s4.body.targeting as any), geo_locations: { cities: [{ key: "1", radius: 80 }] } };
    expect(nextRescueStep({ ...base, targeting: far })).toBeNull();
  });

  it("keeps housing ads' audience rules", () => {
    expect(nextRescueStep({ ...base, housing: true })!.kind).toBe("drop_interests");
  });
});

describe("keeping Meta in line with Topsqill", () => {
  it("puts back a budget or end date changed on Meta", () => {
    const r = budgetDrift({ lifetime: false, wantDailyPaise: 166667, wantEndsAt: new Date("2026-12-11T07:11:40Z"), meta: { daily_budget: "100000", end_time: "2026-12-11T12:41:40+0530" } })!;
    expect(r.fix).toEqual({ dailyBudgetPaise: 166667 });
    expect(r.note).toContain("₹1,000 → ₹1,667");
    expect(budgetDrift({ lifetime: false, wantDailyPaise: 166667, wantEndsAt: null, meta: { daily_budget: "166667" } })).toBeNull();
    expect(budgetDrift({ lifetime: true, wantDailyPaise: 1, wantEndsAt: new Date("2026-12-11T07:00:00Z"), meta: { end_time: "2026-12-15T07:00:00+0000" } })!.fix.endsAt).toBeInstanceOf(Date);
  });
});

import { versionToPause, budgetMove } from "../src/ads/autopilot";
import { sanitizeAdvanced } from "../src/campaigns/advanced";
import { saidYesToWhatsApp } from "../src/ads/ads.service";

describe("text versions", () => {
  const v = (n: number, impressions: number, clicks: number, leads: number, spendPaise: number, paused = false) => ({ n, impressions, clicks, leads, spendPaise, paused });
  it("waits until each running version has 1,000 views", () => {
    expect(versionToPause([v(1, 1500, 30, 0, 10000), v(2, 800, 2, 0, 9000)])).toBeNull();
  });
  it("pauses by cost per lead with enough leads, else by taps", () => {
    expect(versionToPause([v(1, 2000, 40, 5, 50000), v(2, 2000, 30, 2, 60000)])).toMatchObject({ n: 2 });
    expect(versionToPause([v(1, 2000, 40, 4, 50000), v(2, 2000, 38, 3, 45000)])).toBeNull();
    expect(versionToPause([v(1, 2000, 40, 0, 50000), v(2, 2000, 10, 0, 50000), v(3, 2000, 35, 0, 50000)])).toMatchObject({ n: 2 });
  });
  it("always keeps one running", () => {
    expect(versionToPause([v(1, 2000, 40, 0, 1), v(2, 2000, 5, 0, 1, true)])).toBeNull();
  });
});

describe("scale winners, cut losers", () => {
  const base = { dailyPaise: 166700, targetCplPaise: 30000, remainingPaise: 300000, remainingDays: 2 };
  it("scales a winner by 20% inside the approved money", () => {
    const r = budgetMove({ ...base, remainingPaise: 1_000_000, remainingDays: 3, lastDays: [{ spendPaise: 160000, leads: 8 }, { spendPaise: 150000, leads: 7 }, { spendPaise: 140000, leads: 6 }] })!;
    expect(r).toMatchObject({ kind: "scale_up", dailyPaise: 200040 });
  });
  it("suggests adding money when the budget is fully in use", () => {
    const r = budgetMove({ ...base, remainingPaise: 300000, remainingDays: 2, lastDays: [{ spendPaise: 160000, leads: 8 }, { spendPaise: 150000, leads: 7 }, { spendPaise: 140000, leads: 6 }] })!;
    expect(r.kind).toBe("suggest_topup");
  });
  it("trims a loser by 20%, never under ₹300 a day", () => {
    expect(budgetMove({ ...base, lastDays: [{ spendPaise: 150000, leads: 1 }, { spendPaise: 150000, leads: 1 }] })).toMatchObject({ kind: "scale_down", dailyPaise: 133360 });
    expect(budgetMove({ ...base, dailyPaise: 30000, lastDays: [{ spendPaise: 30000, leads: 0 }, { spendPaise: 30000, leads: 0 }] })).toBeNull();
  });
  it("does nothing without a target or while it's in between", () => {
    expect(budgetMove({ ...base, targetCplPaise: 0, lastDays: [] })).toBeNull();
    expect(budgetMove({ ...base, lastDays: [{ spendPaise: 150000, leads: 4 }, { spendPaise: 150000, leads: 4 }] })).toBeNull();
  });
});

describe("instant WhatsApp reply", () => {
  it("keeps a valid template name and asks for consent on the form", () => {
    expect(sanitizeAdvanced({ form: { whatsappReply: " Lead_Welcome " } }).form?.whatsappReply).toBe("lead_welcome");
    expect(() => sanitizeAdvanced({ form: { whatsappReply: "lead welcome!" } })).toThrow(/template name/);
    expect(saidYesToWhatsApp({ whatsapp_ok: "yes" })).toBe(true);
    expect(saidYesToWhatsApp({ whatsapp_ok: "Yes, on WhatsApp" })).toBe(true);
    expect(saidYesToWhatsApp({ whatsapp_ok: "no" })).toBe(false);
    expect(saidYesToWhatsApp({})).toBe(false);
  });
});
