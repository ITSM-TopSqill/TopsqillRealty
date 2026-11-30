import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { CreativeIntelligenceService } from "../src/competitive-intelligence/creative-intelligence.service";

function chainable(rows: unknown[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const self: any = {};
  self.from = () => self;
  self.where = () => self;
  self.orderBy = () => self;
  self.limit = () => Promise.resolve(rows);
  self.then = (resolve: (v: unknown) => void) => resolve(rows);
  return self;
}

/** A queue-based `read.select()` mock: each call returns the next rows array in order. */
function queuedRead(queue: unknown[][]) {
  let i = 0;
  return { select: () => chainable(queue[i++] ?? []) };
}

const COMPETITOR = { id: "c1", ownerId: "u1", name: "Rival Realty", category: "direct", status: "accepted" };
const CAMPAIGN_WITH_LEADS = {
  id: "camp1", ownerId: "u1", name: "Quality-led launch", goal: "Qualified buyers",
  creatives: { headlines: ["Built to last"], primaryTexts: ["Better materials, same budget"], cta: "Book a visit" },
  spendInr: 50000, leadsCount: 40, qualifiedCount: 10,
};
const CAMPAIGN_NO_LEADS = { ...CAMPAIGN_WITH_LEADS, id: "camp2", name: "Untested draft", leadsCount: 0, qualifiedCount: 0 };

function makeService(opts: {
  claudeEnabled?: boolean; jsonResult?: { data: unknown; source: "claude" | "rules" };
  readQueue?: unknown[][];
}) {
  const db = {
    insert: () => ({ values: (v: Record<string, unknown>) => ({ returning: () => Promise.resolve([{ id: "ci1", decisions: {}, ...v }]) }) }),
    update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: "ci1" }]) }) }) }),
  };
  const read = queuedRead(opts.readQueue ?? [[COMPETITOR], [CAMPAIGN_WITH_LEADS], [], []]);
  const claude = {
    enabledFor: vi.fn().mockResolvedValue(opts.claudeEnabled ?? true),
    json: vi.fn().mockResolvedValue(opts.jsonResult ?? { data: {}, source: "claude" }),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new CreativeIntelligenceService(db as any, read as any, claude as any);
}

const SAMPLE_FINDING = {
  id: "find-1", category: "missing_benefit", observation: "Rival Realty's ads never mention build quality.",
  evidence: "Your campaign \"Quality-led launch\" cites better materials and gets a 25% qualified rate; Rival Realty's creative analysis shows only price-led copy.",
  recommendation: "Run a new variant leading with the same quality message across a wider audience.",
  confidence: "medium", risk: "Quality claims must be substantiated.",
};

describe("CreativeIntelligenceService.analyse", () => {
  it("rejects when no competitor is selected", async () => {
    const svc = makeService({});
    await expect(svc.analyse("u1", { competitorIds: [] })).rejects.toThrow(/at least one tracked competitor/i);
  });

  it("refuses when the selected competitor isn't accepted/tracked", async () => {
    const svc = makeService({ readQueue: [[]] });
    await expect(svc.analyse("u1", { competitorIds: ["c1"] })).rejects.toThrow(/none of those competitors/i);
  });

  it("refuses when there are no campaigns with real recorded performance - never compares against a guess", async () => {
    const svc = makeService({ readQueue: [[COMPETITOR], [CAMPAIGN_NO_LEADS]] });
    await expect(svc.analyse("u1", { competitorIds: ["c1"] })).rejects.toThrow(/no campaigns with real recorded performance/i);
  });

  it("refuses when AI is off rather than fabricating findings", async () => {
    const svc = makeService({ claudeEnabled: false });
    await expect(svc.analyse("u1", { competitorIds: ["c1"] })).rejects.toThrow(/ai is off/i);
  });

  it("refuses when Claude returns nothing usable (never saves an empty/fabricated batch)", async () => {
    const svc = makeService({ claudeEnabled: true, jsonResult: { data: { findings: [] }, source: "claude" } });
    await expect(svc.analyse("u1", { competitorIds: ["c1"] })).rejects.toThrow(/couldn.t generate creative-intelligence findings/i);
  });

  it("rejects a finding with no evidence rather than silently accepting it", async () => {
    const bad = { ...SAMPLE_FINDING, evidence: "" };
    const svc = makeService({ claudeEnabled: true, jsonResult: { data: { findings: [bad] }, source: "claude" } });
    await expect(svc.analyse("u1", { competitorIds: ["c1"] })).rejects.toThrow(/no evidence/i);
  });

  it("rejects an invalid category rather than silently accepting it", async () => {
    const bad = { ...SAMPLE_FINDING, category: "not_a_real_category" };
    const svc = makeService({ claudeEnabled: true, jsonResult: { data: { findings: [bad] }, source: "claude" } });
    await expect(svc.analyse("u1", { competitorIds: ["c1"] })).rejects.toThrow(/isn.t a real finding category/i);
  });

  it("persists a validated batch, naming only campaigns with real leads as evidence", async () => {
    const svc = makeService({
      readQueue: [[COMPETITOR], [CAMPAIGN_WITH_LEADS, CAMPAIGN_NO_LEADS], [], []],
      claudeEnabled: true, jsonResult: { data: { findings: [SAMPLE_FINDING] }, source: "claude" },
    });
    const row = await svc.analyse("u1", { competitorIds: ["c1"] });
    expect((row.findings as unknown as { category: string }[])[0].category).toBe("missing_benefit");
    expect(row.campaignIds).toEqual(["camp1"]);
    expect(row.competitorIds).toEqual(["c1"]);
  });

  it("strips a finding that smuggles a competitor performance claim past the model, rather than saving it (Module 11)", async () => {
    const tainted = { ...SAMPLE_FINDING, evidence: "Rival Realty's ads have a 40% conversion rate, clearly outperforming yours." };
    const svc = makeService({ claudeEnabled: true, jsonResult: { data: { findings: [tainted, SAMPLE_FINDING] }, source: "claude" } });
    const row = await svc.analyse("u1", { competitorIds: ["c1"] });
    const findings = row.findings as unknown as { id: string }[];
    expect(findings).toHaveLength(1);
    expect(findings[0].id).toBe("find-1");
  });

  it("refuses when every finding gets stripped as a competitor performance claim, rather than saving an empty batch", async () => {
    const tainted = { ...SAMPLE_FINDING, evidence: "Rival Realty's campaign is highly converting and profitable." };
    const svc = makeService({ claudeEnabled: true, jsonResult: { data: { findings: [tainted] }, source: "claude" } });
    await expect(svc.analyse("u1", { competitorIds: ["c1"] })).rejects.toThrow(/couldn.t generate creative-intelligence findings/i);
  });

  it("feeds real campaign metrics and competitor evidence into the prompt, never inventing a competitor metric", async () => {
    const json = vi.fn().mockResolvedValue({ data: { findings: [SAMPLE_FINDING] }, source: "claude" });
    const svc = makeService({
      readQueue: [[COMPETITOR], [CAMPAIGN_WITH_LEADS], [{ competitorId: "c1", visualStrategy: "static images", copyStrategy: "price-led", commercialStrategy: "budget positioning", classification: ["Price promotion"], confidence: "medium" }], []],
      claudeEnabled: true,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (svc as any).claude.json = json;
    await svc.analyse("u1", { competitorIds: ["c1"] });
    const prompt = json.mock.calls[0][0] as string;
    expect(prompt).toContain("Quality-led launch");
    expect(prompt).toContain("25% qualified rate");
    expect(prompt).toMatch(/never invent a number for a competitor/i);
    expect(prompt).toMatch(/never treat a competitor's ad still running.*as proof/i);
  });
});

describe("CreativeIntelligenceService.resolveFinding", () => {
  it("records an approve/reject decision by finding id", async () => {
    const svc = makeService({ readQueue: [[{ id: "ci1", ownerId: "u1", decisions: {} }]] });
    const row = await svc.resolveFinding("u1", "ci1", "find-1", "approved");
    expect(row).toBeTruthy();
  });
});
