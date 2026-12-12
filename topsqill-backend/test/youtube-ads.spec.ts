import { describe, it, expect } from "vitest";
import { youtubeOps, YT_LIMITS, YT_MIN_DAILY_PAISE } from "../src/ads/google";
import { youtubeIdFrom } from "../src/ads/youtube";
import { platformShare, youtubeDailyInr } from "../src/ads/runner";

const ad = {
  name: "Sky Towers", finalUrl: "https://www.topsqill.tech/listings/1?ad=c1", dailyBudgetPaise: 60_000,
  youtubeVideoId: "dQw4w9WgXcQ", businessName: "Topsqill Realty Noida Sector 150 Office",
  headlines: ["3 BHK in Sector 150 with a long view of the golf course", "3 BHK in Sector 150 with a long view of the golf course", "Book a Site Visit"],
  longHeadlines: ["Spacious 3 BHK homes next to the expressway, ready to move"], descriptions: ["See photos, price and location."],
  logoJpeg: Buffer.from("logo"), cities: ["Noida"],
};

describe("YouTube links", () => {
  it("reads the video id from every kind of YouTube link", () => {
    for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?si=abc", "https://youtube.com/shorts/dQw4w9WgXcQ", "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10"]) {
      expect(youtubeIdFrom(u)).toBe("dQw4w9WgXcQ");
    }
  });
  it("refuses anything that isn't a YouTube video", () => {
    for (const u of ["https://vimeo.com/123456789", "https://www.youtube.com/@topsqill", "not a link", "", null]) expect(youtubeIdFrom(u)).toBeNull();
  });
});

describe("YouTube campaign on Google Ads (Demand Gen)", () => {
  const ops = youtubeOps("123", ad, ["geoTargetConstants/1007751"]) as Record<string, any>[];
  const find = (k: string) => ops.filter((o) => o[k]).map((o) => o[k].create);

  it("is a Demand Gen campaign with its own budget, made paused first", () => {
    const [budget] = find("campaignBudgetOperation");
    expect(budget.explicitlyShared).toBe(false);
    expect(budget.amountMicros).toBe(String(60_000 * 10_000));
    const [campaign] = find("campaignOperation");
    expect(campaign).toMatchObject({ advertisingChannelType: "DEMAND_GEN", status: "PAUSED", targetSpend: {} });
    expect(campaign.advertisingChannelSubType).toBeUndefined();
  });

  it("shows only on YouTube, in the chosen city, in English", () => {
    const [group] = find("adGroupOperation");
    expect(group.type).toBeUndefined();
    expect(group.demandGenAdGroupSettings.channelControls.selectedChannels).toEqual({ youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: false, gmail: false, display: false, maps: false });
    const crit = find("adGroupCriterionOperation");
    expect(crit.map((c) => c.location?.geoTargetConstant ?? c.language?.languageConstant)).toEqual(["geoTargetConstants/1007751", "languageConstants/1000"]);
    expect(find("campaignCriterionOperation")).toHaveLength(0);
  });

  it("plays the YouTube video with a logo, and keeps every text inside Google's limits", () => {
    const [video, logo] = find("assetOperation");
    expect(video.youtubeVideoAsset).toEqual({ youtubeVideoId: "dQw4w9WgXcQ" });
    expect(logo).toMatchObject({ type: "IMAGE", imageAsset: { data: Buffer.from("logo").toString("base64") } });
    const [{ ad: a }] = find("adGroupAdOperation");
    const v = a.demandGenVideoResponsiveAd;
    expect(v.videos[0].asset).toBe(video.resourceName);
    expect(v.logoImages[0].asset).toBe(logo.resourceName);
    expect(v.headlines.length).toBe(2);                          // the repeat is dropped
    for (const h of v.headlines) expect(h.text.length).toBeLessThanOrEqual(YT_LIMITS.headline);
    for (const h of v.longHeadlines) expect(h.text.length).toBeLessThanOrEqual(YT_LIMITS.longHeadline);
    expect(v.businessName.text.length).toBeLessThanOrEqual(YT_LIMITS.businessName);
    expect(a.finalUrls).toEqual([ad.finalUrl]);
  });

  it("never asks Google for less than its daily minimum, and refuses a bad video id", () => {
    const [budget] = (youtubeOps("123", { ...ad, dailyBudgetPaise: 10_000 }, []) as Record<string, any>[]).filter((o) => o.campaignBudgetOperation).map((o) => o.campaignBudgetOperation.create);
    expect(budget.amountMicros).toBe(String(YT_MIN_DAILY_PAISE * 10_000));
    expect(() => youtubeOps("123", { ...ad, youtubeVideoId: "nope" }, [])).toThrow(/YouTube video/);
    expect(() => youtubeOps("123", { ...ad, longHeadlines: [] }, [])).toThrow(/long headline/);
  });
});

describe("splitting the budget across platforms", () => {
  it("gives Meta the most and Search and YouTube equal smaller slices", () => {
    expect(platformShare(["meta"], "meta")).toBe(1);
    expect(platformShare(["meta", "google"], "meta")).toBeCloseTo(0.7);
    expect(platformShare(["meta", "youtube"], "youtube")).toBeCloseTo(0.3);
    expect(platformShare(["meta", "google", "youtube"], "youtube")).toBeCloseTo(3 / 13);
    expect(platformShare(["youtube"], "youtube")).toBe(1);
    expect(platformShare(["meta"], "youtube")).toBe(0);
  });
  it("works out YouTube's rupees a day", () => {
    expect(youtubeDailyInr(["meta", "youtube"], 21_000, 21)).toBe(300);    // under ₹500: too little for YouTube
    expect(youtubeDailyInr(["meta", "youtube"], 35_000, 21)).toBe(500);
  });
});
