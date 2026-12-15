import { describe, it, expect } from "vitest";
import { linkedinBidStep, budgetShift, BID_GAP_MS } from "../src/ads/autopilot";
import { linkedinVersions, linkedinCreativeBody } from "../src/ads/linkedin";
import { adPlatformOf } from "../src/ads/attribution";

const now = Date.UTC(2026, 11, 20);
const bid = (o: Partial<Parameters<typeof linkedinBidStep>[0]> = {}) => linkedinBidStep({
  now, lastChangeAt: now - BID_GAP_MS - 1, adsActive: true, dailyTargetPaise: 100_000,
  lastDaysSpendPaise: [20_000, 30_000], cpcPaise: 15_000, ceilingPaise: 40_000, ...o,
});

describe("LinkedIn bid rescue", () => {
  it("raises the most paid per click ~20% after two weak days", () => {
    const s = bid();
    expect(s).toMatchObject({ kind: "raise_cpc", cpcPaise: 18_000 });
    expect(s!.note).toContain("₹150 to ₹180");
  });
  it("waits while ads are in review, within two days of a change, or after a good day", () => {
    expect(bid({ adsActive: false })).toBeNull();
    expect(bid({ lastChangeAt: now - BID_GAP_MS + 60_000 })).toBeNull();
    expect(bid({ lastDaysSpendPaise: [60_000, 10_000] })).toBeNull();
    expect(bid({ lastDaysSpendPaise: [10_000] })).toBeNull();
  });
  it("stops at the ceiling and says so", () => {
    expect(bid({ cpcPaise: 38_000 })).toMatchObject({ kind: "raise_cpc", cpcPaise: 40_000 });
    expect(bid({ cpcPaise: 40_000 })?.kind).toBe("bid_ceiling");
  });
});

describe("budget between platforms", () => {
  const row = (platform: string, dailyPaise: number, spendPaise: number, qualified: number, floorPaise = 30_000) => ({ platform, dailyPaise, spendPaise, qualified, floorPaise });
  it("moves 20% from the costliest qualified leads to the cheapest", () => {
    const m = budgetShift([row("meta", 300_000, 600_000, 6), row("linkedin", 150_000, 400_000, 1, 100_000)]);
    expect(m).toMatchObject({ from: "linkedin", to: "meta", shiftPaise: 30_000, fromDaily: 120_000, toDaily: 330_000 });
  });
  it("never drops a platform under its own minimum", () => {
    const m = budgetShift([row("meta", 300_000, 600_000, 6), row("linkedin", 110_000, 400_000, 1, 100_000)]);
    expect(m?.shiftPaise).toBe(10_000);
    expect(budgetShift([row("meta", 300_000, 600_000, 6), row("linkedin", 100_000, 400_000, 1, 100_000)])).toBeNull();
  });
  it("needs enough leads, a fair chance, and a real difference", () => {
    expect(budgetShift([row("meta", 300_000, 600_000, 2), row("google", 150_000, 400_000, 1)])).toBeNull();
    // Google has spent less than one of Meta's leads costs: too early to judge
    expect(budgetShift([row("meta", 300_000, 600_000, 6), row("google", 150_000, 50_000, 0)])).toBeNull();
    expect(budgetShift([row("meta", 300_000, 600_000, 6), row("google", 150_000, 210_000, 2)])).toBeNull();
    expect(budgetShift([row("meta", 300_000, 600_000, 6)])).toBeNull();
  });
});

describe("LinkedIn text versions", () => {
  it("keeps the ad's own text first, drops duplicates, at most 3", () => {
    const vs = linkedinVersions({ headline: "A", commentary: "x", versions: [{ headline: "A", commentary: "x" }, { headline: "B", commentary: "y" }, { headline: "C", commentary: "z" }, { headline: "D", commentary: "w" }] });
    expect(vs.map((v) => v.headline)).toEqual(["A", "B", "C"]);
  });
  it("builds an ad posted as the page, linking to the listing", () => {
    const b = linkedinCreativeBody({ adAccountId: "5", organizationId: "9" }, "urn:li:sponsoredCampaign:1", "urn:li:image:2", "https://x/l?ad=1", { headline: "H", commentary: "T" });
    expect(b.creative.inlineContent.post).toMatchObject({ author: "urn:li:organization:9", commentary: "T", contentLandingPage: "https://x/l?ad=1", content: { media: { title: "H", id: "urn:li:image:2" } } });
    expect(b.creative.campaign).toBe("urn:li:sponsoredCampaign:1");
  });
});

describe("which platform brought a lead", () => {
  it("trusts the link's platform only when the campaign runs there", () => {
    expect(adPlatformOf("linkedin", ["meta", "linkedin"])).toBe("linkedin");
    expect(adPlatformOf("tiktok", ["meta", "linkedin"])).toBeNull();
    expect(adPlatformOf(undefined, ["linkedin"])).toBe("linkedin");
    expect(adPlatformOf(undefined, ["meta", "google"])).toBeNull();
  });
});
