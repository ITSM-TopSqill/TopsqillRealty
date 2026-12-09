import { describe, it, expect } from "vitest";
import { journeySteps, type JourneyInput } from "../src/growth-autopilot/journey";

const base: JourneyInput = {
  now: new Date("2026-12-10T06:00:00Z"), stage: null, failed: null, walletFreeInr: 10000,
  rivals: ["A", "B"], researchEveryDays: 7, businessId: "b",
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

describe("build-with-AI journey", () => {
  it("nothing built: ready to build, nothing in progress", () => {
    const r = journeySteps(base);
    expect(r.headline).toBe("Ready to build a campaign.");
    expect(r.currentKey).toBeNull();
    expect(state(r, "money")).toBe("todo");
  });
  it("a build in progress shows its step", () => {
    const r = journeySteps({ ...base, stage: "ads" });
    expect(state(r, "strategy")).toBe("done");
    expect(state(r, "ads")).toBe("active");
    expect(r.currentKey).toBe("ads");
    expect(r.headline).toMatch(/^Building your campaign/);
  });
  it("a running campaign: earlier steps done, now optimising", () => {
    const r = journeySteps({ ...base, campaign: live });
    expect(["rivals", "research", "strategy", "ads", "money", "meta"].map((k) => state(r, k))).toEqual(["done", "done", "done", "done", "done", "done"]);
    expect(r.currentKey).toBe("optimise");
    expect(r.steps.find((s) => s.key === "money")!.summary).toContain("21 days");
  });
  it("a stopped build says why", () => {
    const r = journeySteps({ ...base, failed: { note: "The build stopped: no strategy.", at: "2026-12-09T06:00:00Z" } });
    expect(state(r, "strategy")).toBe("waiting");
    expect(r.headline).toBe("The last build stopped.");
  });
  it("ads in Meta's review keep the launch step active", () => {
    const r = journeySteps({ ...base, campaign: { ...live, delivery: { ...live.delivery!, ads: [{ status: "PENDING_REVIEW", issues: [] }] } } });
    expect(r.currentKey).toBe("meta");
  });
});
