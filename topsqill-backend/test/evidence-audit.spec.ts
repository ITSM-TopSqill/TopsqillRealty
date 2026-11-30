import { describe, it, expect } from "vitest";

import { EvidenceAuditService } from "../src/competitive-intelligence/evidence-audit.service";
import {
  competitors, competitorCreativeAnalyses, competitorLandingPageAnalyses,
  marketGapAnalyses, competitiveStrategies, audienceStrategies,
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
    ]));

    const result = await svc.forCompetitor("u1", "c1");
    expect(result.competitor.name).toBe("Rival Realty");
    // The strategy batch names a different competitor ("c-other") - it must not appear in c1's trail.
    expect(result.entries.find((e) => e.kind === "strategy")).toBeUndefined();
    expect(result.entries.map((e) => e.kind)).toEqual(["audience_strategy", "landing_page", "market_gap", "creative_analysis"]);
    expect(result.entries[2].summary).toMatch(/2 opportunities/);
  });
});
