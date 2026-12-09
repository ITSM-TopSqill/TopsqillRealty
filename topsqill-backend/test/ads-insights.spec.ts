import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/ads/secrets", () => ({ adsSecret: async (n: string) => (n === "meta-ads-token" ? "tok" : null) }));

import { syncInsights } from "../src/ads/runner";
import { metaDaily, metaBreakdowns, setMetaRetryDelays } from "../src/ads/meta";
import { normaliseAds } from "../src/ads/settings";

type Call = { url: URL };
let calls: Call[] = [];
beforeEach(() => {
  calls = [];
  setMetaRetryDelays([0, 0]);
  vi.stubGlobal("fetch", async (url: string | URL) => {
    const u = new URL(String(url));
    calls.push({ url: u });
    if (u.searchParams.get("time_increment") === "1") {
      return new Response(JSON.stringify({ data: [
        { date_start: "2026-12-01", spend: "120.50", impressions: "1000", reach: "800", clicks: "30", actions: [{ action_type: "lead", value: "2" }] },
        { date_start: "2026-12-02", spend: "99", impressions: "900", reach: "700", clicks: "25", actions: [] },
      ] }));
    }
    const b = u.searchParams.get("breakdowns");
    if (b === "age") return new Response(JSON.stringify({ data: [{ age: "25-34", spend: "150", impressions: "1200", clicks: "40", actions: [{ action_type: "lead", value: "2" }] }] }));
    if (b === "publisher_platform,platform_position") return new Response(JSON.stringify({ data: [{ publisher_platform: "instagram", platform_position: "story", spend: "70", impressions: "500", clicks: "10" }] }));
    return new Response(JSON.stringify({ data: [] }));
  });
});

describe("meta insights readers", () => {
  it("reads one row per day with spend in paise and leads from actions", async () => {
    const days = await metaDaily({ token: "t", version: "v25.0" }, "c1", "2026-12-01", "2026-12-02");
    expect(days).toEqual([
      { day: "2026-12-01", spendPaise: 12050, impressions: 1000, reach: 800, clicks: 30, leads: 2 },
      { day: "2026-12-02", spendPaise: 9900, impressions: 900, reach: 700, clicks: 25, leads: 0 },
    ]);
    expect(calls[0].url.searchParams.get("time_range")).toBe(JSON.stringify({ since: "2026-12-01", until: "2026-12-02" }));
  });

  it("reads each audience split with its own call and labels placements", async () => {
    const parts = await metaBreakdowns({ token: "t", version: "v25.0" }, "c1");
    expect(calls).toHaveLength(6);      // age, gender, placement, region, hour + per-ad (versions)
    expect(parts).toContainEqual({ dimension: "age", value: "25-34", spendPaise: 15000, impressions: 1200, clicks: 40, leads: 2 });
    expect(parts).toContainEqual({ dimension: "placement", value: "instagram · story", spendPaise: 7000, impressions: 500, clicks: 10, leads: 0 });
  });
});

describe("syncInsights", () => {
  const settings = normaliseAds({ meta: { adAccountId: "111", pageId: "222" } as never });
  function fakeQ(existingDays: number) {
    const sqls: { text: string; params: unknown[] }[] = [];
    const q = (async (text: string, params: unknown[] = []) => {
      sqls.push({ text, params });
      if (text.includes("count(*)")) return [{ n: existingDays }];
      return [];
    }) as never;
    return { q, sqls };
  }

  it("backfills since launch the first time, stores each day, then the split", async () => {
    const { q, sqls } = fakeQ(0);
    const launched = new Date(Date.now() - 3 * 86_400_000);
    await syncInsights(q, settings, "camp1", { id: "d1", platform: "meta", external_campaign_id: "c1", created_at: launched, breakdowns_synced_at: null });
    const range = JSON.parse(calls[0].url.searchParams.get("time_range")!);
    expect(range.since).toBe(new Date(launched.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10));
    const upserts = sqls.filter((s) => s.text.includes("insert into campaign_insights_daily"));
    expect(upserts).toHaveLength(2);
    expect(upserts[0].params).toEqual([expect.any(String), "camp1", "d1", "meta", "2026-12-01", 12050, 1000, 800, 30, 2]);
    expect(sqls.some((s) => s.text.startsWith("delete from campaign_insight_breakdowns"))).toBe(true);
    expect(sqls.filter((s) => s.text.includes("insert into campaign_insight_breakdowns"))).toHaveLength(2);
    expect(sqls.some((s) => s.text.includes("breakdowns_synced_at = now()"))).toBe(true);
  });

  it("afterwards only refreshes the last 7 days, and skips the split within 6 hours", async () => {
    const { q, sqls } = fakeQ(5);
    await syncInsights(q, settings, "camp1", { id: "d1", platform: "meta", external_campaign_id: "c1", created_at: new Date(Date.now() - 40 * 86_400_000), breakdowns_synced_at: new Date(Date.now() - 3_600_000) });
    const range = JSON.parse(calls[0].url.searchParams.get("time_range")!);
    expect(range.since).toBe(new Date(Date.now() - 6 * 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10));
    expect(calls).toHaveLength(1);
    expect(sqls.some((s) => s.text.includes("campaign_insight_breakdowns"))).toBe(false);
  });

  it("does nothing for a platform that isn't set up", async () => {
    const { q, sqls } = fakeQ(0);
    await syncInsights(q, settings, "camp1", { id: "d2", platform: "google", external_campaign_id: "customers/1/campaigns/7" });
    expect(calls).toHaveLength(0);
    expect(sqls).toHaveLength(0);
  });
});

describe("hour-of-day split", () => {
  it("asks for the last 89 days rather than all time", async () => {
    await metaBreakdowns({ token: "t", version: "v25.0" }, "c1");
    const hour = calls.find((c) => c.url.searchParams.get("breakdowns") === "hourly_stats_aggregated_by_advertiser_time_zone")!;
    expect(hour.url.searchParams.get("date_preset")).toBeNull();
    expect(JSON.parse(hour.url.searchParams.get("time_range")!).since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
