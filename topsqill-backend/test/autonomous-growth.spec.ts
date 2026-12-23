import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { AutonomousGrowthService } from "../src/competitive-intelligence/autonomous-growth.service";
import { businesses, competitors, marketGapAnalyses, competitiveStrategies, audienceStrategies, autonomousGrowthRuns } from "../src/db/schema";

const BUSINESS = { id: "b1", ownerId: "u1", name: "Acme Realty", autonomousGrowthEnabled: true, autonomousGrowthIntervalDays: 7, autonomousGrowthLastRunAt: null };

/** select() keyed by which table .from() names - good enough for unit tests that don't need real SQL filtering. */
function makeRead(rowsByTable: Map<unknown, unknown[]>) {
  return {
    select: () => ({
      from: (table: unknown) => {
        const rows = rowsByTable.get(table) ?? [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const self: any = {};
        self.where = () => self;
        self.orderBy = () => self;
        self.limit = () => Promise.resolve(rows);
        self.then = (resolve: (v: unknown) => void) => resolve(rows);
        return self;
      },
    }),
  };
}

function makeDb(opts: { claimSucceeds?: boolean; inserted?: Record<string, unknown>[]; business?: Record<string, unknown> }) {
  return {
    update: () => ({
      set: (patch: Record<string, unknown>) => ({
        where: () => ({ returning: () => Promise.resolve(opts.claimSucceeds === false ? [] : [{ ...(opts.business ?? BUSINESS), ...patch }]) }),
      }),
    }),
    insert: () => ({
      values: (v: Record<string, unknown>) => { opts.inserted?.push(v); return Promise.resolve([{ id: "run1", ...v }]); },
    }),
  };
}

function makeService(opts: {
  rowsByTable?: Map<unknown, unknown[]>;
  claimSucceeds?: boolean;
  business?: Record<string, unknown>;
  inserted?: Record<string, unknown>[];
  gapResult?: unknown; gapError?: Error;
  strategyResult?: unknown; strategyError?: Error;
  audienceResult?: unknown; audienceError?: Error;
}) {
  const inserted = opts.inserted ?? [];
  const read = makeRead(opts.rowsByTable ?? new Map());
  const db = makeDb({ claimSucceeds: opts.claimSucceeds, inserted, business: opts.business });
  const notifications = { create: vi.fn().mockResolvedValue(null) };
  const gaps = { analyse: opts.gapError ? vi.fn().mockRejectedValue(opts.gapError) : vi.fn().mockResolvedValue(opts.gapResult ?? { id: "gap1", opportunities: [{ id: "o1" }] }) };
  const strategies = { generate: opts.strategyError ? vi.fn().mockRejectedValue(opts.strategyError) : vi.fn().mockResolvedValue(opts.strategyResult ?? { id: "strat1", strategies: [{ id: "s1" }] }) };
  const audiences = { generate: opts.audienceError ? vi.fn().mockRejectedValue(opts.audienceError) : vi.fn().mockResolvedValue(opts.audienceResult ?? { id: "aud1", segments: [{ id: "a1" }] }) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const svc = new AutonomousGrowthService(db as any, read as any, notifications as any, gaps as any, strategies as any, audiences as any);
  return { svc, inserted, notifications, gaps, strategies, audiences };
}

describe("AutonomousGrowthService.getConfig / setConfig", () => {
  it("refuses a business that doesn't belong to the owner", async () => {
    const { svc } = makeService({ rowsByTable: new Map<any, any>([[businesses, []]]) });
    await expect(svc.getConfig("u1", "b-not-mine")).rejects.toThrow(/business profile could not be found/i);
  });

  it("returns the current config", async () => {
    const { svc } = makeService({ rowsByTable: new Map<any, any>([[businesses, [BUSINESS]]]) });
    const cfg = await svc.getConfig("u1", "b1");
    expect(cfg.enabled).toBe(true);
    expect(cfg.intervalDays).toBe(7);
  });

  it("clamps the interval to 1-30 days", async () => {
    const { svc } = makeService({ rowsByTable: new Map<any, any>([[businesses, [BUSINESS]]]) });
    expect((await svc.setConfig("u1", "b1", { enabled: true, intervalDays: 0 })).intervalDays).toBe(1);
    expect((await svc.setConfig("u1", "b1", { enabled: true, intervalDays: 90 })).intervalDays).toBe(30);
  });

  it("defaults to 'recommendations' mode and rejects an unrecognised mode rather than saving it (Module 13 operating modes)", async () => {
    const { svc } = makeService({ rowsByTable: new Map<any, any>([[businesses, [BUSINESS]]]) });
    expect((await svc.setConfig("u1", "b1", { enabled: true })).mode).toBe("recommendations");
    expect((await svc.setConfig("u1", "b1", { enabled: true, mode: "autonomous_execution" })).mode).toBe("recommendations");
  });

  it("accepts 'research_only' as a real mode", async () => {
    const { svc } = makeService({ rowsByTable: new Map<any, any>([[businesses, [BUSINESS]]]) });
    expect((await svc.setConfig("u1", "b1", { enabled: true, mode: "research_only" })).mode).toBe("research_only");
  });
});

describe("AutonomousGrowthService.runDueBusinesses", () => {
  it("records a skipped run when there are no accepted competitors - never fabricates a finding", async () => {
    const inserted: Record<string, unknown>[] = [];
    const { svc } = makeService({
      inserted,
      rowsByTable: new Map<any, any>([[businesses, [{ id: "b1" }]], [competitors, []]]),
    });
    const result = await svc.runDueBusinesses();
    expect(result.ran).toBe(1);
    expect(inserted[0].status).toBe("skipped");
    expect(inserted[0].reason).toMatch(/no accepted competitors/i);
  });

  it("skips a business already sitting on too many unreviewed suggestions", async () => {
    const manyOpportunities = { decisions: {}, count: 16 };
    const inserted: Record<string, unknown>[] = [];
    const { svc, gaps } = makeService({
      inserted,
      rowsByTable: new Map<any, any>([
        [businesses, [{ id: "b1" }]],
        [competitors, [{ id: "c1" }]],
        [marketGapAnalyses, [manyOpportunities]],
        [competitiveStrategies, []],
        [audienceStrategies, []],
      ]),
    });
    await svc.runDueBusinesses();
    expect(gaps.analyse).not.toHaveBeenCalled();
    expect(inserted[0].reason).toMatch(/unreviewed suggestions/i);
  });

  it("runs the full pipeline and notifies the owner when it finds real opportunities", async () => {
    const inserted: Record<string, unknown>[] = [];
    const { svc, notifications } = makeService({
      inserted,
      rowsByTable: new Map<any, any>([
        [businesses, [{ id: "b1", ownerId: "u1", name: "Acme Realty" }]],
        [competitors, [{ id: "c1" }, { id: "c2" }]],
        [marketGapAnalyses, []],
        [competitiveStrategies, []],
        [audienceStrategies, []],
      ]),
    });
    const result = await svc.runDueBusinesses();
    expect(result.ran).toBe(1);
    expect(inserted[0].status).toBe("completed");
    expect(inserted[0].opportunityCount).toBe(1);
    expect(inserted[0].strategyCount).toBe(1);
    expect(inserted[0].segmentCount).toBe(1);
    expect(notifications.create).toHaveBeenCalledTimes(1);
    expect(notifications.create.mock.calls[0][0].title).toMatch(/new competitive intelligence/i);
  });

  it("in 'research_only' mode, runs only the gap analysis and skips strategy/audience generation entirely (Module 13 operating modes)", async () => {
    const inserted: Record<string, unknown>[] = [];
    const { svc, strategies, audiences } = makeService({
      inserted,
      business: { id: "b1", ownerId: "u1", name: "Acme Realty", autonomousGrowthMode: "research_only" },
      rowsByTable: new Map<any, any>([
        [businesses, [{ id: "b1" }]],
        [competitors, [{ id: "c1" }]],
        [marketGapAnalyses, []], [competitiveStrategies, []], [audienceStrategies, []],
      ]),
    });
    await svc.runDueBusinesses();
    expect(strategies.generate).not.toHaveBeenCalled();
    expect(audiences.generate).not.toHaveBeenCalled();
    expect(inserted[0].strategyCount).toBe(0);
    expect(inserted[0].segmentCount).toBe(0);
    expect(inserted[0].reason).toMatch(/research-only mode/i);
  });

  it("still surfaces gap opportunities even when strategy/audience generation finds nothing to build on", async () => {
    const inserted: Record<string, unknown>[] = [];
    const { svc, notifications } = makeService({
      inserted,
      strategyError: new Error("nothing to build on"),
      audienceError: new Error("nothing to build on"),
      rowsByTable: new Map<any, any>([
        [businesses, [{ id: "b1", ownerId: "u1", name: "Acme Realty" }]],
        [competitors, [{ id: "c1" }]],
        [marketGapAnalyses, []], [competitiveStrategies, []], [audienceStrategies, []],
      ]),
    });
    await svc.runDueBusinesses();
    expect(inserted[0].status).toBe("completed");
    expect(inserted[0].strategyCount).toBe(0);
    expect(notifications.create).toHaveBeenCalledTimes(1);
  });

  it("records a failed run when the gap analysis itself fails, rather than fabricating a result", async () => {
    const inserted: Record<string, unknown>[] = [];
    const { svc, notifications } = makeService({
      inserted,
      gapError: new Error("AI is off right now"),
      rowsByTable: new Map<any, any>([
        [businesses, [{ id: "b1", ownerId: "u1", name: "Acme Realty" }]],
        [competitors, [{ id: "c1" }]],
        [marketGapAnalyses, []], [competitiveStrategies, []], [audienceStrategies, []],
      ]),
    });
    await svc.runDueBusinesses();
    expect(inserted[0].status).toBe("failed");
    expect(inserted[0].reason).toMatch(/ai is off/i);
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it("skips a business another instance already claimed, without running it twice", async () => {
    const inserted: Record<string, unknown>[] = [];
    const { svc, gaps } = makeService({
      inserted, claimSucceeds: false,
      rowsByTable: new Map<any, any>([[businesses, [{ id: "b1" }]]]),
    });
    const result = await svc.runDueBusinesses();
    expect(result.ran).toBe(0);
    expect(gaps.analyse).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });
});
