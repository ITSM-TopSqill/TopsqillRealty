import { Injectable, Inject, NotFoundException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { DB_READ, type Database } from "../db/db.module";
import {
  competitors, competitorCreativeAnalyses, competitorLandingPageAnalyses,
  marketGapAnalyses, competitiveStrategies, audienceStrategies, creativeIntelligenceAnalyses,
} from "../db/schema";
import type { EvidenceSource } from "./evidence-provenance";

type AuditEntryBase = {
  id: string; kind: "creative_analysis" | "landing_page" | "market_gap" | "strategy" | "audience_strategy" | "creative_intelligence";
  createdAt: Date; source: string; evidenceSource: EvidenceSource; summary: string;
};
export type AuditEntry = AuditEntryBase & { ageDays: number; stale: boolean };

/**
 * Data freshness (Module 15): a competitor's real ads/pages change - an
 * observation this old is flagged as worth a fresh look, never silently
 * deleted (deleting a member's own saved history without being asked is
 * exactly the kind of surprising, hard-to-reverse action this feature
 * avoids everywhere else).
 */
export const STALE_AFTER_DAYS = 180;

/**
 * Data Governance & Audit (Module 15, evidence-trail half) + Competitive
 * Performance Learning (Module 11, source-labelling half): a single,
 * time-ordered read of every AI-generated claim this account has saved
 * about one competitor - what was said, when, from which module, and
 * labelled by evidence source (publicly observed, entered by hand, or AI
 * reasoning over the above - never confused with a verified fact) -
 * assembled entirely from rows that already exist. No new calculation, no
 * new AI call; this is read-only, for a member (or a reviewer) to answer
 * "what has the AI said about this competitor, and how solid is it."
 *
 * The other half of Module 15 - hardening the prompts themselves against
 * text embedded in fetched ads/pages that tries to act as instructions -
 * lives in each generator service's own prompt (competitor-creative-
 * analysis.service.ts, landing-page-intelligence.service.ts,
 * competitive-intelligence.service.ts summarisePatterns), not here. The
 * other half of Module 11 - stripping any output that would imply a
 * competitor's actual performance - lives in evidence-provenance.ts's
 * stripCompetitorPerformanceClaims, applied where that risk is real
 * (market-gap.service.ts, creative-intelligence.service.ts).
 */
@Injectable()
export class EvidenceAuditService {
  constructor(@Inject(DB_READ) private readonly read: Database) {}

  async forCompetitor(userId: string, competitorId: string): Promise<{ competitor: { id: string; name: string }; entries: AuditEntry[] }> {
    const [competitor] = await this.read.select({ id: competitors.id, name: competitors.name }).from(competitors)
      .where(and(eq(competitors.id, competitorId), eq(competitors.ownerId, userId))).limit(1);
    if (!competitor) throw new NotFoundException("That competitor could not be found.");

    const [creative, landing, gapRows, stratRows, audRows, creativeIntel] = await Promise.all([
      this.read.select().from(competitorCreativeAnalyses).where(and(eq(competitorCreativeAnalyses.ownerId, userId), eq(competitorCreativeAnalyses.competitorId, competitorId))).orderBy(desc(competitorCreativeAnalyses.createdAt)),
      this.read.select().from(competitorLandingPageAnalyses).where(and(eq(competitorLandingPageAnalyses.ownerId, userId), eq(competitorLandingPageAnalyses.competitorId, competitorId))).orderBy(desc(competitorLandingPageAnalyses.createdAt)),
      this.read.select().from(marketGapAnalyses).where(eq(marketGapAnalyses.ownerId, userId)).orderBy(desc(marketGapAnalyses.createdAt)),
      this.read.select().from(competitiveStrategies).where(eq(competitiveStrategies.ownerId, userId)).orderBy(desc(competitiveStrategies.createdAt)),
      this.read.select().from(audienceStrategies).where(eq(audienceStrategies.ownerId, userId)).orderBy(desc(audienceStrategies.createdAt)),
      this.read.select().from(creativeIntelligenceAnalyses).where(eq(creativeIntelligenceAnalyses.ownerId, userId)).orderBy(desc(creativeIntelligenceAnalyses.createdAt)),
    ]);

    const entries = [
      // Ad text pulled from Meta's Ad Library is public record; a member's own typed-in ad text is user-provided - neither is AI reasoning.
      ...creative.map((r): AuditEntryBase => ({
        id: r.id, kind: "creative_analysis", createdAt: r.createdAt, source: r.inputSource === "manual" ? "entered by hand" : "Meta Ad Library",
        evidenceSource: r.inputSource === "manual" ? "user_provided" : "publicly_observed",
        summary: `Creative-strategy analysis over ${r.adCount} ad(s) for "${r.searchTerms}" - classified ${r.classification.join(", ") || "unclassified"} (${r.confidence} confidence).`,
      })),
      ...landing.map((r): AuditEntryBase => ({
        id: r.id, kind: "landing_page", createdAt: r.createdAt, source: r.inputSource === "manual" ? "entered by hand" : "fetched live",
        evidenceSource: r.inputSource === "manual" ? "user_provided" : "publicly_observed",
        summary: `Landing-page analysis${r.url ? ` of ${r.url}` : ""} - headline "${r.headline}", ${r.offers.length} offer(s), ${r.ctas.length} CTA(s) (${r.confidence} confidence).`,
      })),
      // Gap/strategy/audience/creative-intelligence batches are saved per owner, grounded in a SET
      // of competitors, not one each - only the batches that actually named this competitor belong
      // in its trail. Every one of these is Claude's reasoning OVER the evidence above, never a
      // fact in its own right - always labelled ai_inference.
      ...gapRows.filter((r) => (r.competitorIds as string[]).includes(competitorId)).map((r): AuditEntryBase => ({
        id: r.id, kind: "market_gap", createdAt: r.createdAt, source: "claude", evidenceSource: "ai_inference",
        summary: `Market-gap analysis - ${(r.opportunities as unknown as unknown[]).length} opportunit${(r.opportunities as unknown as unknown[]).length === 1 ? "y" : "ies"} found, comparing against this and ${(r.competitorIds as string[]).length - 1} other competitor(s).`,
      })),
      ...stratRows.filter((r) => (r.competitorIds as string[]).includes(competitorId)).map((r): AuditEntryBase => ({
        id: r.id, kind: "strategy", createdAt: r.createdAt, source: "claude", evidenceSource: "ai_inference",
        summary: `Differentiation strategies generated - ${(r.strategies as unknown as unknown[]).length} strateg${(r.strategies as unknown as unknown[]).length === 1 ? "y" : "ies"}.`,
      })),
      ...audRows.filter((r) => (r.competitorIds as string[]).includes(competitorId)).map((r): AuditEntryBase => ({
        id: r.id, kind: "audience_strategy", createdAt: r.createdAt, source: "claude", evidenceSource: "ai_inference",
        summary: `Audience-segment hypotheses generated - ${(r.segments as unknown as unknown[]).length} segment(s).`,
      })),
      ...creativeIntel.filter((r) => (r.competitorIds as string[]).includes(competitorId)).map((r): AuditEntryBase => ({
        id: r.id, kind: "creative_intelligence", createdAt: r.createdAt, source: "claude", evidenceSource: "ai_inference",
        summary: `Creative-intelligence comparison against your own campaigns - ${(r.findings as unknown as unknown[]).length} finding(s).`,
      })),
    ]
      .map((e) => {
        const ageDays = Math.floor((Date.now() - e.createdAt.getTime()) / 86_400_000);
        return { ...e, ageDays, stale: ageDays > STALE_AFTER_DAYS };
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return { competitor, entries };
  }
}
