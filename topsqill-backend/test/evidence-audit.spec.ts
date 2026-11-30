import { describe, it, expect } from "vitest";

import { EvidenceAuditService, STALE_AFTER_DAYS } from "../src/competitive-intelligence/evidence-audit.service";
import {
  competitors, competitorCreativeAnalyses, competitorLandingPageAnalyses,
  marketGapAnalyses, competitiveStrategies, audienceStrategies, creativeIntelligenceAnalyses,
} from "../src/db/schema";

const COMPETITOR = { id: "c1", name: "Rival Realty" };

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

function makeService(rowsByTable: Map<unknown, unknown[]>) {
  const read = {
    select: () => ({
      from: (table: unknown) => chainable(rowsByTable.get(table) ?? []),
    }),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new EvidenceAuditService(read as any);
}

describe("EvidenceAuditService.forCompetitor", () => {
  it("refuses a competitor that doesn't belong to the owner", async () => {
    const svc = makeService(new Map([[competitors, []]]));
    await expect(svc.forCompetitor("u1", "c-not-mine")).rejects.toThrow(/competitor could not be found/i);
  });

  it("merges every module's saved claims into one time-ordered trail", async () => {
    const svc = makeService(new Map<unknown, unknown[]>([
      [competitors, [COMPETITOR]],
      [competitorCreativeAnalyses, [{ id: "a1", createdAt: new Date("2026-01-01"), inputSource: "manual", adCount: 2, searchTerms: "rival realty", classification: ["Price promotion"], confidence: "medium" }]],
      [competitorLandingPageAnalyses, [{ id: "l1", createdAt: new Date("2026-01-03"), inputSource: "fetched", url: "https://rival.example", headline: "Move in by Diwali", offers: ["10% off"], ctas: ["Book a visit"], confidence: "high" }]],
      [marketGapAnalyses, [{ id: "g1", createdAt: new Date("2026-01-02"), competitorIds: ["c1", "c2"], opportunities: [{ id: "o1" }, { id: "o2" }] }]],
      [competitiveStrategies, [{ id: "s1", createdAt: new Date("2026-01-05"), competitorIds: ["c-other"], strategies: [{ id: "x1" }] }]],
      [audienceStrategies, [{ id: "aud1", createdAt: new Date("2026-01-04"), competitorIds: ["c1"], segments: [{ id: "seg1" }] }]],
      [creativeIntelligenceAnalyses, [{ id: "ci1", createdAt: new Date("2025-12-30"), competitorIds: ["c1"], findings: [{ id: "f1" }] }]],
    ]));

    const result = await svc.forCompetitor("u1", "c1");
    expect(result.competitor.name).toBe("Rival Realty");
    // The strategy batch names a different competitor ("c-other") - it must not appear in c1's trail.
    expect(result.entries.find((e) => e.kind === "strategy")).toBeUndefined();
    expect(result.entries.map((e) => e.kind)).toEqual(["audience_strategy", "landing_page", "market_gap", "creative_analysis", "creative_intelligence"]);
    expect(result.entries[2].summary).toMatch(/2 opportunities/);
  });

  it("labels every entry by evidence source - public/user-provided facts never conflated with AI reasoning", async () => {
    const svc = makeService(new Map<unknown, unknown[]>([
      [competitors, [COMPETITOR]],
      [competitorCreativeAnalyses, [{ id: "a1", createdAt: new Date("2026-01-01"), inputSource: "meta_api", adCount: 2, searchTerms: "x", classification: [], confidence: "low" }]],
      [competitorLandingPageAnalyses, [{ id: "l1", createdAt: new Date("2026-01-02"), inputSource: "manual", url: null, headline: "h", offers: [], ctas: [], confidence: "low" }]],
      [marketGapAnalyses, [{ id: "g1", createdAt: new Date("2026-01-03"), competitorIds: ["c1"], opportunities: [] }]],
    ]));
    const result = await svc.forCompetitor("u1", "c1");
    const byKind = Object.fromEntries(result.entries.map((e) => [e.kind, e.evidenceSource]));
    expect(byKind.creative_analysis).toBe("publicly_observed");
    expect(byKind.landing_page).toBe("user_provided");
    expect(byKind.market_gap).toBe("ai_inference");
  });

  it("flags an observation older than the retention window as stale, without ever deleting it (Module 15)", async () => {
    const oldDate = new Date(Date.now() - (STALE_AFTER_DAYS + 10) * 86_400_000);
    const freshDate = new Date();
    const svc = makeService(new Map<unknown, unknown[]>([
      [competitors, [COMPETITOR]],
      [competitorCreativeAnalyses, [
        { id: "old", createdAt: oldDate, inputSource: "meta_api", adCount: 1, searchTerms: "x", classification: [], confidence: "low" },
        { id: "fresh", createdAt: freshDate, inputSource: "meta_api", adCount: 1, searchTerms: "x", classification: [], confidence: "low" },
      ]],
    ]));
    const result = await svc.forCompetitor("u1", "c1");
    const byId = Object.fromEntries(result.entries.map((e) => [e.id, e]));
    expect(byId.old.stale).toBe(true);
    expect(byId.old.ageDays).toBeGreaterThan(STALE_AFTER_DAYS);
    expect(byId.fresh.stale).toBe(false);
  });
});
