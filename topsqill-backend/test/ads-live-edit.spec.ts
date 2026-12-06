import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/ads/secrets", () => ({ adsSecret: async (n: string) => (n === "meta-ads-token" ? "tok" : null) }));
vi.mock("../src/ads/settings", async (orig) => {
  const real = await orig<typeof import("../src/ads/settings")>();
  return { ...real, loadAds: async () => real.normaliseAds({ meta: { adAccountId: "111", pageId: "222", apiVersion: "v25.0" } as never }) };
});

import { metaUpdateAdset, setMetaRetryDelays } from "../src/ads/meta";
import { liveBudgetPlan, applyLiveBudget, adVersions, setVersionLive } from "../src/ads/runner";

type Call = { url: string; method: string; body: any };
let calls: Call[] = [];
beforeEach(() => {
  calls = []; setMetaRetryDelays([0, 0]);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ success: true }));
  });
});

function fakePool(handler: (text: string, params: unknown[]) => unknown[]) {
  const sqls: { text: string; params: unknown[] }[] = [];
  const pool = { query: async (text: string, params: unknown[] = []) => { sqls.push({ text, params }); return { rows: handler(text, params) }; } };
  return { pool: pool as never, sqls };
}

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 6, 6);

describe("liveBudgetPlan", () => {
  const ds = [{ id: "m", platform: "meta", budgetInr: 7000, spendPaise: 300_000 }, { id: "g", platform: "google", budgetInr: 3000, spendPaise: 100_000 }];
  const c = { budgetInr: 10000, days: 20, endsAt: new Date(now + 10 * DAY) };

  it("splits extra money in the current proportion and spreads what's left over the days left", () => {
    const p = liveBudgetPlan(c, ds, 5000, 0, now);
    expect(p.budgetInr).toBe(15000);
    expect(p.deliveries.map((d) => d.budgetInr)).toEqual([10500, 4500]);
    // Meta: ₹10,500 - ₹3,000 spent = ₹7,500 over 10 days.
    expect(p.deliveries[0].dailyPaise).toBe(75_000);
    expect(p.deliveries[1].dailyPaise).toBe(35_000);
    expect(p.endsAt.getTime()).toBe(c.endsAt.getTime());
  });

  it("adding days moves the end and lowers the daily amount", () => {
    const p = liveBudgetPlan(c, ds, 0, 10, now);
    expect(p.days).toBe(30);
    expect(p.daysLeft).toBe(20);
    expect(p.endsAt.getTime()).toBe(now + 20 * DAY);
    expect(p.deliveries[0].dailyPaise).toBe(20_000);
  });

  it("refuses a plan that leaves under ₹300 a day", () => {
    expect(() => liveBudgetPlan(c, ds, 0, 60, now)).toThrow(/under the ₹300 a day/);
  });

  it("refuses when the dates are over and no days are added", () => {
    expect(() => liveBudgetPlan({ ...c, endsAt: new Date(now - DAY) }, ds, 1000, 0, now)).toThrow(/dates are over/);
  });
});

describe("metaUpdateAdset", () => {
  it("sends a daily budget and the new end", async () => {
    const end = new Date(now + 5 * DAY);
    await metaUpdateAdset({ token: "t", version: "v25.0" }, "as1", { dailyBudgetPaise: 50_000, endsAt: end });
    expect(calls[0].url).toContain("/as1");
    expect(calls[0].body).toMatchObject({ daily_budget: 50_000, end_time: end.toISOString() });
  });
  it("sends a lifetime budget instead of a daily one, never below Meta's floor", async () => {
    await metaUpdateAdset({ token: "t", version: "v25.0" }, "as1", { lifetimeBudgetPaise: 5000, dailyBudgetPaise: 1 });
    expect(calls[0].body).toEqual({ lifetime_budget: 10000 });
  });
});

describe("applyLiveBudget", () => {
  it("updates the Meta ad set and records the new budgets", async () => {
    const { pool, sqls } = fakePool((t) => (t.startsWith("select * from campaign_deliveries") ? [{ id: "m", platform: "meta", external: { adsetId: "AS" }, daily_budget_paise: 40_000 }] : []));
    const plan = liveBudgetPlan({ budgetInr: 10000, days: 20, endsAt: new Date(now + 10 * DAY) }, [{ id: "m", platform: "meta", budgetInr: 10000, spendPaise: 0 }], 2000, 5, now);
    const r = await applyLiveBudget(pool, "c1", plan, false, true);
    expect(r.errors).toEqual([]);
    expect(calls[0].url).toContain("/AS");
    expect(calls[0].body.daily_budget).toBe(plan.deliveries[0].dailyPaise);
    expect(calls[0].body.end_time).toBe(plan.endsAt.toISOString());
    const upd = sqls.find((s) => s.text.startsWith("update campaign_deliveries set budget_inr"))!;
    expect(upd.params).toEqual(["m", 12000, plan.deliveries[0].dailyPaise]);
  });
});

describe("text versions on a live campaign", () => {
  it("lists one ad per version in order", () => {
    expect(adVersions({ campaignId: "c", adId: "a1", adId_3: "a3", adId_2: "a2", creativeId: "x" })).toEqual([
      { n: 1, adId: "a1" }, { n: 2, adId: "a2" }, { n: 3, adId: "a3" },
    ]);
  });

  const delivery = (paused: number[] = []) => [{ id: "d", external: { adId: "a1", adId_2: "a2", pausedVersions: paused } }];

  it("pauses one version's ad and remembers it", async () => {
    const { pool, sqls } = fakePool((t) => (t.startsWith("select * from campaign_deliveries") ? delivery() : []));
    await setVersionLive(pool, "c1", 2, false);
    expect(calls[0].url).toContain("/a2");
    expect(calls[0].body).toEqual({ status: "PAUSED" });
    const saved = JSON.parse(String(sqls.find((s) => s.text.startsWith("update campaign_deliveries set external"))!.params[1]));
    expect(saved.pausedVersions).toEqual([2]);
  });

  it("never pauses the last running version", async () => {
    const { pool } = fakePool((t) => (t.startsWith("select * from campaign_deliveries") ? delivery([2]) : []));
    await expect(setVersionLive(pool, "c1", 1, false)).rejects.toThrow(/at least one version/);
    expect(calls).toHaveLength(0);
  });

  it("restarts a paused version", async () => {
    const { pool, sqls } = fakePool((t) => (t.startsWith("select * from campaign_deliveries") ? delivery([2]) : []));
    await setVersionLive(pool, "c1", 2, true);
    expect(calls[0].body).toEqual({ status: "ACTIVE" });
    expect(JSON.parse(String(sqls.at(-1)!.params[1])).pausedVersions).toEqual([]);
  });
});
