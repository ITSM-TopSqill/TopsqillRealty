import { Injectable, Inject, NotFoundException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { DB_READ, type Database } from "../db/db.module";
import {
  competitors, competitorCreativeAnalyses, competitorLandingPageAnalyses,
  marketGapAnalyses, competitiveStrategies, audienceStrategies,
} from "../db/schema";

export type AuditEntry = {
  id: string; kind: "creative_analysis" | "landing_page" | "market_gap" | "strategy" | "audience_strategy";
  createdAt: Date; source: string; summary: string;
};

/**
 * Data Governance & Audit (Module 15, evidence-trail half): a single,
 * time-ordered read of every AI-generated claim this account has saved
 * about one competitor - what was said, when, and from which module -
 * assembled entirely from rows that already exist. No new calculation, no
 * new AI call; this is read-only, for a member (or a reviewer) to answer
 * "what has the AI said about this competitor, and when."
 *
 * The other half - hardening the prompts themselves against text embedded
 * in fetched ads/pages that tries to act as instructions - lives in each
 * generator service's own prompt (competitor-creative-analysis.service.ts,
 * landing-page-intelligence.service.ts, competitive-intelligence.service.ts
 * summarisePatterns), not here.
 */
@Injectable()
export class EvidenceAuditService {
  constructor(@Inject(DB_READ) private readonly read: Database) {}

  async forCompetitor(userId: string, competitorId: string): Promise<{ competitor: { id: string; name: string }; entries: AuditEntry[] }> {
    const [competitor] = await this.read.select({ id: competitors.id, name: competitors.name }).from(competitors)
      .where(and(eq(competitors.id, competitorId), eq(competitors.ownerId, userId))).limit(1);
    if (!competitor) throw new NotFoundException("That competitor could not be found.");

    const [creative, landing, gapRows, stratRows, audRows] = await Promise.all([
      this.read.select().from(competitorCreativeAnalyses).where(and(eq(competitorCreativeAnalyses.ownerId, userId), eq(competitorCreativeAnalyses.competitorId, competitorId))).orderBy(desc(competitorCreativeAnalyses.createdAt)),
      this.read.select().from(competitorLandingPageAnalyses).where(and(eq(competitorLandingPageAnalyses.ownerId, userId), eq(competitorLandingPageAnalyses.competitorId, competitorId))).orderBy(desc(competitorLandingPageAnalyses.createdAt)),
      this.read.select().from(marketGapAnalyses).where(eq(marketGapAnalyses.ownerId, userId)).orderBy(desc(marketGapAnalyses.createdAt)),
      this.read.select().from(competitiveStrategies).where(eq(competitiveStrategies.ownerId, userId)).orderBy(desc(competitiveStrategies.createdAt)),
      this.read.select().from(audienceStrategies).where(eq(audienceStrategies.ownerId, userId)).orderBy(desc(audienceStrategies.createdAt)),
    ]);

    const entries: AuditEntry[] = [
      ...creative.map((r): AuditEntry => ({
        id: r.id, kind: "creative_analysis", createdAt: r.createdAt, source: r.inputSource === "manual" ? "entered by hand" : "Meta Ad Library",
        summary: `Creative-strategy analysis over ${r.adCount} ad(s) for "${r.searchTerms}" - classified ${r.classification.join(", ") || "unclassified"} (${r.confidence} confidence).`,
      })),
      ...landing.map((r): AuditEntry => ({
        id: r.id, kind: "landing_page", createdAt: r.createdAt, source: r.inputSource === "manual" ? "entered by hand" : "fetched live",
        summary: `Landing-page analysis${r.url ? ` of ${r.url}` : ""} - headline "${r.headline}", ${r.offers.length} offer(s), ${r.ctas.length} CTA(s) (${r.confidence} confidence).`,
      })),
      // Gap/strategy/audience batches are saved per owner, grounded in a SET of
      // competitors, not one each - only the batches that actually named this
      // competitor belong in its trail.
      ...gapRows.filter((r) => (r.competitorIds as string[]).includes(competitorId)).map((r): AuditEntry => ({
        id: r.id, kind: "market_gap", createdAt: r.createdAt, source: "claude",
        summary: `Market-gap analysis - ${(r.opportunities as unknown as unknown[]).length} opportunit${(r.opportunities as unknown as unknown[]).length === 1 ? "y" : "ies"} found, comparing against this and ${(r.competitorIds as string[]).length - 1} other competitor(s).`,
      })),
      ...stratRows.filter((r) => (r.competitorIds as string[]).includes(competitorId)).map((r): AuditEntry => ({
        id: r.id, kind: "strategy", createdAt: r.createdAt, source: "claude",
        summary: `Differentiation strategies generated - ${(r.strategies as unknown as unknown[]).length} strateg${(r.strategies as unknown as unknown[]).length === 1 ? "y" : "ies"}.`,
      })),
      ...audRows.filter((r) => (r.competitorIds as string[]).includes(competitorId)).map((r): AuditEntry => ({
        id: r.id, kind: "audience_strategy", createdAt: r.createdAt, source: "claude",
        summary: `Audience-segment hypotheses generated - ${(r.segments as unknown as unknown[]).length} segment(s).`,
      })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return { competitor, entries };
  }
}
