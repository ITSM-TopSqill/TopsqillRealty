import { describe, it, expect } from "vitest";

import { PerformanceLearningService } from "../src/competitive-intelligence/performance-learning.service";
import {
  campaigns, competitorCreativeAnalyses, competitorLandingPageAnalyses,
  marketGapAnalyses, competitiveStrategies, creativeConcepts, audienceStrategies, creativeIntelligenceAnalyses,
} from "../src/db/schema";

function chainable(rows: unknown[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const self: any = {};
  self.from = () => self;
  self.where = () => self;
  self.groupBy = () => self;
  self.then = (resolve: (v: unknown) => void) => resolve(rows);
  return self;
}

function makeService(rowsByTable: Map<unknown, unknown[]>) {
  const read = { select: () => ({ from: (table: unknown) => chainable(rowsByTable.get(table) ?? []) }) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new PerformanceLearningService(read as any);
}

describe("PerformanceLearningService.summary", () => {
  it("labels your own campaigns with real leads as first-party observed, never a competitor claim", async () => {
    const svc = makeService(new Map<unknown, unknown[]>([
      [campaigns, [{ count: 3, totalLeads: 120, totalQualified: 30, totalSpendInr: 150000 }]],
    ]));
    const row = await svc.summary("u1");
    expect(row.ownPerformance).toEqual({ campaignsWithRealData: 3, totalLeads: 120, totalQualified: 30, totalSpendInr: 150000 });
    expect(row.evidenceBySource.first_party_observed.count).toBe(3);
  });

  it("splits ad/landing-page evidence into publicly-observed vs user-provided by input source", async () => {
    const svc = makeService(new Map<unknown, unknown[]>([
      [competitorCreativeAnalyses, [{ inputSource: "meta_api", n: 4 }, { inputSource: "manual", n: 2 }]],
      [competitorLandingPageAnalyses, [{ inputSource: "fetched", n: 3 }]],
    ]));
    const row = await svc.summary("u1");
    expect(row.evidenceBySource.publicly_observed.count).toBe(7);
    expect(row.evidenceBySource.user_provided.count).toBe(2);
  });

  it("counts every generated opportunity/strategy/concept/segment/finding as AI inference, never a verified fact", async () => {
    const svc = makeService(new Map<unknown, unknown[]>([
      [marketGapAnalyses, [{ opportunities: [{ id: "o1" }, { id: "o2" }] }]],
      [competitiveStrategies, [{ strategies: [{ id: "s1" }] }]],
      [creativeConcepts, [{ concepts: [{ id: "c1" }, { id: "c2" }, { id: "c3" }] }]],
      [audienceStrategies, [{ segments: [{ id: "a1" }] }]],
      [creativeIntelligenceAnalyses, [{ findings: [{ id: "f1" }] }]],
    ]));
    const row = await svc.summary("u1");
    expect(row.evidenceBySource.ai_inference.count).toBe(8);
  });

  it("always states the core principle - a running ad is never proof of performance", async () => {
    const svc = makeService(new Map());
    const row = await svc.summary("u1");
    expect(row.principle).toMatch(/never treated as proof/i);
  });
});
