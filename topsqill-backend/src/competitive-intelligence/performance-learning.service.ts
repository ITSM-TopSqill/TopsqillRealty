import { Injectable, Inject } from "@nestjs/common";
import { eq, sql } from "drizzle-orm";
import { DB_READ, type Database } from "../db/db.module";
import {
  campaigns, competitorCreativeAnalyses, competitorLandingPageAnalyses,
  marketGapAnalyses, competitiveStrategies, creativeConcepts, audienceStrategies, creativeIntelligenceAnalyses,
} from "../db/schema";
import { EVIDENCE_SOURCE_LABEL, type EvidenceSource } from "./evidence-provenance";

/**
 * Competitive Performance Learning (Module 11): the account-wide version
 * of the evidence-source labelling in EvidenceAuditService - a single
 * read answering "how much of what I'm looking at is a verified fact
 * versus AI reasoning," across every competitor, not just one. Only your
 * own campaigns with real recorded leads count as first-party performance
 * evidence; nothing here is ever computed as, or implies, a competitor's
 * actual results - that data has never been available to this feature.
 */
@Injectable()
export class PerformanceLearningService {
  constructor(@Inject(DB_READ) private readonly read: Database) {}

  async summary(userId: string) {
    const [ownCampaigns, creativeRows, landingRows, gapRows, stratRows, conceptRows, audRows, ciRows] = await Promise.all([
      this.read.select({
        count: sql<number>`count(*)`, totalLeads: sql<number>`coalesce(sum(${campaigns.leadsCount}), 0)`,
        totalQualified: sql<number>`coalesce(sum(${campaigns.qualifiedCount}), 0)`, totalSpendInr: sql<number>`coalesce(sum(${campaigns.spendInr}), 0)`,
      }).from(campaigns).where(sql`${campaigns.ownerId} = ${userId} and ${campaigns.leadsCount} > 0`),
      this.read.select({ inputSource: competitorCreativeAnalyses.inputSource, n: sql<number>`count(*)` }).from(competitorCreativeAnalyses).where(eq(competitorCreativeAnalyses.ownerId, userId)).groupBy(competitorCreativeAnalyses.inputSource),
      this.read.select({ inputSource: competitorLandingPageAnalyses.inputSource, n: sql<number>`count(*)` }).from(competitorLandingPageAnalyses).where(eq(competitorLandingPageAnalyses.ownerId, userId)).groupBy(competitorLandingPageAnalyses.inputSource),
      this.read.select({ opportunities: marketGapAnalyses.opportunities }).from(marketGapAnalyses).where(eq(marketGapAnalyses.ownerId, userId)),
      this.read.select({ strategies: competitiveStrategies.strategies }).from(competitiveStrategies).where(eq(competitiveStrategies.ownerId, userId)),
      this.read.select({ concepts: creativeConcepts.concepts }).from(creativeConcepts).where(eq(creativeConcepts.ownerId, userId)),
      this.read.select({ segments: audienceStrategies.segments }).from(audienceStrategies).where(eq(audienceStrategies.ownerId, userId)),
      this.read.select({ findings: creativeIntelligenceAnalyses.findings }).from(creativeIntelligenceAnalyses).where(eq(creativeIntelligenceAnalyses.ownerId, userId)),
    ]);

    const countOf = (rows: { inputSource: string; n: number }[], key: string) => Number(rows.find((r) => r.inputSource === key)?.n ?? 0);
    const sumArrays = (rows: Record<string, unknown[]>[], field: string) => rows.reduce((sum, r) => sum + (Array.isArray(r[field]) ? r[field].length : 0), 0);

    const bySource: Record<EvidenceSource, number> = {
      first_party_observed: Number(ownCampaigns[0]?.count ?? 0),
      publicly_observed: countOf(creativeRows, "meta_api") + countOf(landingRows, "fetched"),
      user_provided: countOf(creativeRows, "manual") + countOf(landingRows, "manual"),
      licensed_third_party: 0,
      platform_reported: 0,
      ai_inference: sumArrays(gapRows as never, "opportunities") + sumArrays(stratRows as never, "strategies")
        + sumArrays(conceptRows as never, "concepts") + sumArrays(audRows as never, "segments") + sumArrays(ciRows as never, "findings"),
    };

    return {
      ownPerformance: {
        campaignsWithRealData: Number(ownCampaigns[0]?.count ?? 0),
        totalLeads: Number(ownCampaigns[0]?.totalLeads ?? 0),
        totalQualified: Number(ownCampaigns[0]?.totalQualified ?? 0),
        totalSpendInr: Number(ownCampaigns[0]?.totalSpendInr ?? 0),
      },
      evidenceBySource: Object.fromEntries(Object.entries(bySource).map(([k, n]) => [k, { count: n, label: EVIDENCE_SOURCE_LABEL[k as EvidenceSource] }])),
      principle: "A competitor's ad still running - or how long it's run - is never treated as proof it performs well. Only your own campaigns above (first-party observed) carry real recorded performance; everything else here is a public observation or AI reasoning over one.",
    };
  }
}
