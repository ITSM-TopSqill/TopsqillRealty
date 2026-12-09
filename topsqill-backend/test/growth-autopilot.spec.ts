import { describe, it, expect } from "vitest";
import { pickStrategy, pickConcept, autopilotBudget, endEarlyReason } from "../src/growth-autopilot/plan";

describe("autopilot choices", () => {
  it("picks the best-supported strategy not rejected or used", () => {
    const items = [{ id: "a", confidence: "medium" }, { id: "b", confidence: "high" }, { id: "c", confidence: "high" }];
    expect(pickStrategy(items, {}, new Set())?.id).toBe("b");
    expect(pickStrategy(items, { b: "rejected" }, new Set())?.id).toBe("c");
    expect(pickStrategy(items, { b: "rejected" }, new Set(["c"]))?.id).toBe("a");
    expect(pickStrategy(items, {}, new Set(["a", "b", "c"]))).toBeNull();
  });
  it("picks the best concept that has a headline and text", () => {
    const cs = [{ id: 1, confidence: "high", headlines: [""], primaryTexts: ["x"] }, { id: 2, confidence: "medium", headlines: ["H"], primaryTexts: ["T"] }];
    expect(pickConcept(cs)?.id).toBe(2);
  });
});

describe("autopilot budget", () => {
  it("takes the limit's share for the days, inside what's left", () => {
    expect(autopilotBudget({ monthlyInr: 10000, days: 21, committedInr: 0, minCampaignInr: 5000 })).toEqual({ budgetInr: 7000 });
    expect(autopilotBudget({ monthlyInr: 10000, days: 21, committedInr: 3500, minCampaignInr: 5000 })).toEqual({ budgetInr: 6500 });
  });
  it("waits when the rest of the limit is under the minimum", () => {
    expect(autopilotBudget({ monthlyInr: 10000, days: 21, committedInr: 7000, minCampaignInr: 5000 })).toHaveProperty("wait");
    expect(autopilotBudget({ monthlyInr: 5000, days: 21, committedInr: 0, minCampaignInr: 5000 })).toHaveProperty("wait");
  });
});

describe("ending early", () => {
  it("ends after a week with 40%+ spent and no enquiry, not before", () => {
    expect(endEarlyReason({ daysRunning: 7.5, spendInr: 3000, budgetInr: 7000, leads: 0 })).toContain("without one enquiry");
    expect(endEarlyReason({ daysRunning: 6, spendInr: 3000, budgetInr: 7000, leads: 0 })).toBeNull();
    expect(endEarlyReason({ daysRunning: 8, spendInr: 3000, budgetInr: 7000, leads: 1 })).toBeNull();
    expect(endEarlyReason({ daysRunning: 8, spendInr: 2000, budgetInr: 7000, leads: 0 })).toBeNull();
  });
});
