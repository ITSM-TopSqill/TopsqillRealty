import { Injectable, Inject, BadRequestException, NotFoundException } from "@nestjs/common";
import { and, desc, eq, lt, isNull, or, sql } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businesses, competitors, marketGapAnalyses, competitiveStrategies, audienceStrategies, autonomousGrowthRuns } from "../db/schema";
import { newId } from "../common/ids";
import { NotificationsService } from "../notifications/notifications.service";
import { MarketGapAnalysisService } from "./market-gap.service";
import { CompetitiveStrategyService } from "./competitive-strategy.service";
import { AudienceStrategyService } from "./audience-strategy.service";

const MAX_INTERVAL_DAYS = 30;
const MIN_INTERVAL_DAYS = 1;
export const AUTONOMOUS_GROWTH_MODES = ["research_only", "recommendations"] as const;
export type AutonomousGrowthMode = (typeof AUTONOMOUS_GROWTH_MODES)[number];
/** Businesses actually run per tick - a deliberately slow pace, since every run spends real Claude usage three times over (gap, strategy, audience). */
const BATCH_SIZE = 3;
/** Skip a business already sitting on this many undecided suggestions - more autonomous output would just pile up unread, not help. */
const MAX_PENDING = 15;
const MAX_COMPETITORS = 5;

type UndecidedRow = { decisions: Record<string, "approved" | "rejected">; count: number };

/**
 * Autonomous Growth Strategist (Module 13): with a member's explicit
 * opt-in per business, periodically runs the same Market Gap -> Strategy
 * -> Audience Strategy pipeline a member would otherwise trigger by hand,
 * and notifies them once there's something new to review. Never
 * auto-applies anything - every opportunity, strategy and segment it
 * creates lands in the normal approve/reject queue those services already
 * own, with the same refuse-rather-than-fabricate discipline (AI off, a
 * failed generation, or no accepted competitors all end the run quietly,
 * recorded as 'skipped' or 'failed', never as a fabricated result).
 *
 * Deliberately lives in the API process (not the separate worker/ binary):
 * reusing MarketGapAnalysisService/CompetitiveStrategyService/
 * AudienceStrategyService directly, rather than re-implementing their
 * prompts and validation in raw SQL, is the whole point - one source of
 * truth for what "a real opportunity" looks like. The periodic trigger
 * (see src/main.ts) calls `runDueBusinesses`, which claims each due
 * business with a single conditional UPDATE before working it, so running
 * more than one API instance never double-runs the same business.
 */
@Injectable()
export class AutonomousGrowthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DB_READ) private readonly read: Database,
    private readonly notifications: NotificationsService,
    private readonly gaps: MarketGapAnalysisService,
    private readonly strategies: CompetitiveStrategyService,
    private readonly audiences: AudienceStrategyService,
  ) {}

  async getConfig(userId: string, businessId: string) {
    const business = await this.ownedBusiness(userId, businessId);
    return {
      enabled: business.autonomousGrowthEnabled,
      intervalDays: business.autonomousGrowthIntervalDays,
      mode: business.autonomousGrowthMode as AutonomousGrowthMode,
      lastRunAt: business.autonomousGrowthLastRunAt,
    };
  }

  async setConfig(userId: string, businessId: string, input: { enabled: boolean; intervalDays?: number; mode?: string }) {
    await this.ownedBusiness(userId, businessId);
    const intervalDays = Math.min(MAX_INTERVAL_DAYS, Math.max(MIN_INTERVAL_DAYS, Math.round(input.intervalDays ?? 7)));
    const mode = (AUTONOMOUS_GROWTH_MODES as readonly string[]).includes(input.mode ?? "") ? (input.mode as AutonomousGrowthMode) : "recommendations";
    const [row] = await this.db.update(businesses)
      .set({ autonomousGrowthEnabled: input.enabled, autonomousGrowthIntervalDays: intervalDays, autonomousGrowthMode: mode })
      .where(eq(businesses.id, businessId)).returning();
    return { enabled: row.autonomousGrowthEnabled, intervalDays: row.autonomousGrowthIntervalDays, mode: row.autonomousGrowthMode as AutonomousGrowthMode, lastRunAt: row.autonomousGrowthLastRunAt };
  }

  async listRuns(userId: string, businessId: string) {
    await this.ownedBusiness(userId, businessId);
    const rows = await this.read.select().from(autonomousGrowthRuns)
      .where(eq(autonomousGrowthRuns.businessId, businessId)).orderBy(desc(autonomousGrowthRuns.createdAt)).limit(20);
    return { items: rows };
  }

  private async ownedBusiness(userId: string, businessId: string) {
    const [row] = await this.read.select().from(businesses).where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId))).limit(1);
    if (!row) throw new NotFoundException("That business profile could not be found.");
    return row;
  }

  /**
   * The scheduled entry point (no human caller - see src/main.ts). Claims
   * up to BATCH_SIZE due businesses with a conditional UPDATE (so this is
   * safe to call from more than one API instance), then runs each one.
   */
  async runDueBusinesses() {
    const due = await this.read.select({ id: businesses.id }).from(businesses)
      .where(and(
        eq(businesses.autonomousGrowthEnabled, true),
        or(isNull(businesses.autonomousGrowthLastRunAt), lt(businesses.autonomousGrowthLastRunAt, sql`now() - (${businesses.autonomousGrowthIntervalDays} || ' days')::interval`)),
      ))
      .limit(BATCH_SIZE * 3);   // a few extra, since another instance may claim some first

    let ran = 0;
    for (const { id } of due) {
      if (ran >= BATCH_SIZE) break;
      const claimed = await this.claim(id);
      if (!claimed) continue;   // another instance (or a concurrent tick) got there first
      await this.runOne(claimed);
      ran++;
    }
    return { ran };
  }

  /** Atomically marks a business as "running now" - the UPDATE's own WHERE re-checks due-ness, so only one caller ever gets the row back. */
  private async claim(businessId: string) {
    const [row] = await this.db.update(businesses)
      .set({ autonomousGrowthLastRunAt: new Date() })
      .where(and(
        eq(businesses.id, businessId),
        eq(businesses.autonomousGrowthEnabled, true),
        or(isNull(businesses.autonomousGrowthLastRunAt), lt(businesses.autonomousGrowthLastRunAt, sql`now() - (${businesses.autonomousGrowthIntervalDays} || ' days')::interval`)),
      ))
      .returning();
    return row ?? null;
  }

  private async runOne(business: typeof businesses.$inferSelect) {
    const record = (patch: Partial<typeof autonomousGrowthRuns.$inferInsert>) =>
      this.db.insert(autonomousGrowthRuns).values({ id: newId(), ownerId: business.ownerId, businessId: business.id, status: "skipped", ...patch }).catch(() => null);

    const accepted = await this.read.select({ id: competitors.id }).from(competitors)
      .where(and(eq(competitors.ownerId, business.ownerId), eq(competitors.status, "accepted"), or(eq(competitors.businessId, business.id), isNull(competitors.businessId)))).limit(MAX_COMPETITORS);
    if (!accepted.length) { await record({ reason: "No accepted competitors tracked yet." }); return; }
    const competitorIds = accepted.map((c) => c.id);

    const pending = await this.pendingCount(business.id);
    if (pending >= MAX_PENDING) { await record({ reason: `Already ${pending} unreviewed suggestions for this business - skipped so output doesn't pile up unread.` }); return; }

    const mode = (business.autonomousGrowthMode as AutonomousGrowthMode) ?? "recommendations";
    try {
      const gap = await this.gaps.analyse(business.ownerId, { businessId: business.id, competitorIds });
      const opportunities = (gap.opportunities as unknown as { id: string }[]).length;

      let strategyBatch: Awaited<ReturnType<CompetitiveStrategyService["generate"]>> | null = null;
      let audienceBatch: Awaited<ReturnType<AudienceStrategyService["generate"]>> | null = null;
      if (mode === "recommendations") {
        try { strategyBatch = await this.strategies.generate(business.ownerId, { businessId: business.id, competitorIds, marketGapAnalysisId: gap.id }); }
        catch { /* a thin gap analysis can leave strategy generation with nothing to build on - the gap findings alone are still worth surfacing */ }

        try { audienceBatch = await this.audiences.generate(business.ownerId, { businessId: business.id, competitorIds }); }
        catch { /* same - audience hypotheses are a bonus, not a dependency */ }
      }

      const strategyCount = strategyBatch ? (strategyBatch.strategies as unknown as { id: string }[]).length : 0;
      const segmentCount = audienceBatch ? (audienceBatch.segments as unknown as { id: string }[]).length : 0;

      await record({
        status: "completed",
        reason: mode === "research_only"
          ? `Found ${opportunities} opportunit${opportunities === 1 ? "y" : "ies"} (research-only mode - strategy/audience generation skipped).`
          : `Found ${opportunities} opportunit${opportunities === 1 ? "y" : "ies"}, ${strategyCount} strateg${strategyCount === 1 ? "y" : "ies"}, ${segmentCount} audience segment${segmentCount === 1 ? "" : "s"}.`,
        marketGapAnalysisId: gap.id, competitiveStrategyId: strategyBatch?.id ?? null, audienceStrategyId: audienceBatch?.id ?? null,
        opportunityCount: opportunities, strategyCount, segmentCount,
      });

      await this.notifications.create({
        userId: business.ownerId, kind: "competitor", targetType: "business", targetId: business.id,
        title: `New competitive intelligence for ${business.name}`,
        body: `Your autonomous growth agent found ${opportunities} market-gap opportunit${opportunities === 1 ? "y" : "ies"}${strategyCount ? ` and ${strategyCount} strategy suggestion${strategyCount === 1 ? "" : "s"}` : ""} to review.`,
      }).catch(() => null);
    } catch (e) {
      await record({ status: "failed", reason: (e as Error).message.slice(0, 300) });
    }
  }

  private async pendingCount(businessId: string) {
    const [gapRows, stratRows, audRows] = await Promise.all([
      this.read.select({ decisions: marketGapAnalyses.decisions, count: sql<number>`jsonb_array_length(${marketGapAnalyses.opportunities})` }).from(marketGapAnalyses).where(eq(marketGapAnalyses.businessId, businessId)),
      this.read.select({ decisions: competitiveStrategies.decisions, count: sql<number>`jsonb_array_length(${competitiveStrategies.strategies})` }).from(competitiveStrategies).where(eq(competitiveStrategies.businessId, businessId)),
      this.read.select({ decisions: audienceStrategies.decisions, count: sql<number>`jsonb_array_length(${audienceStrategies.segments})` }).from(audienceStrategies).where(eq(audienceStrategies.businessId, businessId)),
    ]);
    const undecided = (rows: UndecidedRow[]) => rows.reduce((sum, r) => sum + Math.max(0, Number(r.count) - Object.keys(r.decisions ?? {}).length), 0);
    return undecided(gapRows) + undecided(stratRows) + undecided(audRows);
  }
}
