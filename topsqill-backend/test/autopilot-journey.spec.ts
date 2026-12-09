import { describe, it, expect } from "vitest";
import { journeySteps, type JourneyInput } from "../src/growth-autopilot/journey";

const base: JourneyInput = {
  now: new Date("2026-12-10T06:00:00Z"), enabled: true, monthlyInr: 10000, days: 21, committedInr: 0, walletFreeInr: 10000,
  rivals: ["A", "B"], researchEveryDays: 7, waiting: null, businessId: "b",
  research: { status: "completed", reason: null, at: "2026-12-09T06:30:00Z", opportunities: 6, strategies: 2, segments: 5 },
  campaign: null,
};
const live: NonNullable<JourneyInput["campaign"]> = {
  id: "c", name: "X", status: "active", budgetInr: 7000, spendInr: 500, leads: 0, launchedAt: "2026-12-09T06:26:00Z", endsAt: "2026-12-30T06:26:00Z",
  createdAt: "2026-12-09T06:26:00Z", autoOptimize: true, strategy: { label: "Trust", confidence: "high" }, concept: { angle: "Proof" },
  headlines: ["H1", "H2", "H3"], primaryTexts: ["T1", "T2"],
  delivery: { status: "live", impressions: 1200, reach: 900, clicks: 14, ads: [{ status: "ACTIVE", issues: [] }, { status: "ACTIVE", issues: [] }], checkedAt: null },
  changes: [], changeCount: 0,
};
const state = (r: ReturnType<typeof journeySteps>, k: string) => r.steps.find((s) => s.key === k)!.state;

describe("autopilot journey", () => {
  it("a running campaign: earlier steps done, now optimising and waiting for enquiries", () => {
    const r = journeySteps({ ...base, campaign: live });
    expect(["rivals", "research", "strategy", "ads", "money", "meta"].map((k) => state(r, k))).toEqual(["done", "done", "done", "done", "done", "done"]);
    expect(state(r, "optimise")).toBe("active");
    expect(r.currentKey).toBe("optimise");
    expect(r.steps.find((s) => s.key === "ads")!.items).toContain("Version 2: H2");
  });
  it("shows where it's stuck when waiting for money", () => {
    const r = journeySteps({ ...base, waiting: { kind: "waiting_wallet", note: "Waiting for money", at: "2026-12-09T06:00:00Z" } });
    expect(state(r, "money")).toBe("waiting");
    expect(r.currentKey).toBe("money");
    expect(r.headline).toContain("Set money aside");
  });
  it("ads in Meta's review keep the launch step active", () => {
    const r = journeySteps({ ...base, campaign: { ...live, delivery: { ...live.delivery!, ads: [{ status: "PENDING_REVIEW", issues: [] }] } } });
    expect(state(r, "meta")).toBe("active");
    expect(r.currentKey).toBe("meta");
  });
  it("off: nothing is active", () => {
    const r = journeySteps({ ...base, enabled: false, campaign: live });
    expect(r.currentKey).toBeNull();
    expect(r.steps.some((s) => s.state === "active" || s.state === "waiting")).toBe(false);
  });
});
