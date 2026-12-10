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

describe("build-with-AI pipeline", () => {
  it("ends at launch: no optimise/results/next steps", () => {
    const keys = journeySteps(base).steps.map((s) => s.key);
    expect(keys).toEqual(["rivals", "research", "strategy", "ads", "money", "meta"]);
  });
  it("nothing built: ready to build", () => {
    const r = journeySteps(base);
    expect(r.headline).toBe("Ready to build a campaign.");
    expect(r.currentKey).toBeNull();
  });
  it("a build in progress shows its step", () => {
    const r = journeySteps({ ...base, stage: "ads" });
    expect(state(r, "strategy")).toBe("done");
    expect(state(r, "ads")).toBe("active");
    expect(r.headline).toMatch(/^Building your campaign/);
  });
  it("launched with ads running: every step done, links to the campaign", () => {
    const r = journeySteps({ ...base, campaign: live });
    expect(r.steps.every((s) => s.state === "done")).toBe(true);
    expect(r.currentKey).toBeNull();
    expect(r.headline).toMatch(/runs and optimises on its own/);
    expect(r.steps.find((s) => s.key === "meta")!.link!.href).toBe("/campaigns/c");
  });
  it("launched but ads not synced yet: done, not '0 ads running'", () => {
    const r = journeySteps({ ...base, campaign: { ...live, delivery: null } });
    expect(state(r, "meta")).toBe("done");
    expect(r.steps.find((s) => s.key === "meta")!.summary).not.toMatch(/0 ads/);
  });
  it("only a review holds it", () => {
    const meta = journeySteps({ ...base, campaign: { ...live, delivery: { ...live.delivery!, ads: [{ status: "PENDING_REVIEW", issues: [] }] } } });
    expect(meta.currentKey).toBe("meta");
    const ours = journeySteps({ ...base, campaign: { ...live, status: "review", launchedAt: null } });
    expect(ours.steps.find((s) => s.key === "meta")!.summary).toMatch(/Topsqill's review/);
  });
  it("a stopped build says why", () => {
    const r = journeySteps({ ...base, failed: { note: "The build stopped: no strategy.", at: "2026-12-09T06:00:00Z" } });
    expect(state(r, "strategy")).toBe("waiting");
  });
  it("an ended campaign: ready to build another, with the planned days and why it ended", () => {
    const r = journeySteps({ ...base, campaign: { ...live, status: "completed", days: 21, endsAt: "2026-12-09T06:30:00Z", endReason: "Ended by you", delivery: null } });
    expect(r.headline).toMatch(/Ready to build another/);
    expect(r.steps.find((s) => s.key === "money")!.summary).toBe("₹7,000 set aside for 21 days (about ₹333 a day).");
    expect(r.steps.find((s) => s.key === "meta")!.summary).toBe("Launched 9 Dec; ended 9 Dec (ended by you).");
  });
});
