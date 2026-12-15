import { describe, it, expect } from "vitest";
import { linkedinBodies, idOf, LI_MIN_DAILY_PAISE, LI_LIMITS } from "../src/ads/linkedin";
import { platformShare } from "../src/ads/runner";
import { normaliseAds } from "../src/ads/settings";

const ctx = { adAccountId: "512352200", organizationId: "5515715", currency: "INR", maxCpcInr: 150 };
const ad = {
  name: "Sky Towers", finalUrl: "https://www.topsqill.tech/listings/1?ad=c1&utm_source=linkedin", dailyBudgetPaise: 150_000,
  headline: "3 BHK in Sector 150 with a golf course view, ready to move in this spring", commentary: "See photos, price and location.",
  imageUrl: "https://example.com/p.jpg", locations: ["urn:li:geo:1", "urn:li:geo:1", "urn:li:geo:2"],
};

describe("LinkedIn campaign bodies", () => {
  const b = linkedinBodies(ctx, ad, "urn:li:sponsoredCampaignGroup:9", "urn:li:sponsoredCampaign:7", "urn:li:image:X");

  it("makes an active campaign group on Topsqill's ad account", () => {
    expect(b.group).toMatchObject({ account: "urn:li:sponsoredAccount:512352200", status: "ACTIVE" });
    expect(typeof b.group.runSchedule.start).toBe("number");
  });

  it("is a paused website-visit Sponsored Content campaign with manual cost per click, in rupees", () => {
    expect(b.campaign).toMatchObject({
      campaignGroup: "urn:li:sponsoredCampaignGroup:9", type: "SPONSORED_UPDATES", objectiveType: "WEBSITE_VISIT",
      costType: "CPC", unitCost: { amount: "150.00", currencyCode: "INR" }, dailyBudget: { amount: "1500.00", currencyCode: "INR" },
      locale: { country: "US", language: "en" }, offsiteDeliveryEnabled: false, politicalIntent: "NOT_POLITICAL", status: "PAUSED",
    });
    expect(b.campaign.targetingCriteria.include.and[0].or["urn:li:adTargetingFacet:locations"]).toEqual(["urn:li:geo:1", "urn:li:geo:2"]);
  });

  it("posts the ad as Topsqill's page, linking to the listing", () => {
    const c = b.creative.creative;
    expect(c).toMatchObject({ campaign: "urn:li:sponsoredCampaign:7", intendedStatus: "ACTIVE" });
    expect(c.inlineContent.post).toMatchObject({ author: "urn:li:organization:5515715", contentLandingPage: ad.finalUrl, lifecycleState: "PUBLISHED", visibility: "PUBLIC" });
    expect(c.inlineContent.post.adContext.dscAdAccount).toBe("urn:li:sponsoredAccount:512352200");
    expect(c.inlineContent.post.content.media.id).toBe("urn:li:image:X");
    expect(c.inlineContent.post.content.media.title.length).toBeLessThanOrEqual(LI_LIMITS.headline);
  });

  it("never asks LinkedIn for less than its daily minimum, and needs a location", () => {
    expect(linkedinBodies(ctx, { ...ad, dailyBudgetPaise: 10_000 }).campaign.dailyBudget.amount).toBe((LI_MIN_DAILY_PAISE / 100).toFixed(2));
    expect(() => linkedinBodies(ctx, { ...ad, locations: [] })).toThrow(/location/);
  });

  it("reads ids from either urn or bare number", () => {
    expect(idOf("urn:li:sponsoredCampaign:123")).toBe("123");
    expect(idOf("123")).toBe("123");
    expect(idOf(null)).toBe("");
  });
});

describe("LinkedIn settings and budget share", () => {
  it("tidies the ids, currency and click cap", () => {
    const s = normaliseAds({ linkedin: { adAccountId: "urn:li:sponsoredAccount:512", organizationId: " 55 15 ", apiVersion: "latest", currency: "inr", maxCpcInr: 1 } } as never);
    expect(s.linkedin).toEqual({ adAccountId: "512", organizationId: "5515", apiVersion: "202611", currency: "INR", maxCpcInr: 20, maxCpcCeilingInr: 400 });
  });
  it("takes the same slice as Search and YouTube", () => {
    expect(platformShare(["meta", "linkedin"], "linkedin")).toBeCloseTo(0.3);
    expect(platformShare(["linkedin"], "linkedin")).toBe(1);
  });
});

import { linkedinErrorText } from "../src/ads/linkedin";
describe("LinkedIn error text", () => {
  it("lists each field LinkedIn refused", () => {
    const t = linkedinErrorText({ message: "Multiple errors occurred during the input validation. Please see errorDetails for more information.",
      errorDetails: { inputErrors: [{ description: "Start date must be in the future", input: { inputPath: { fieldPath: "runSchedule.start" } } }, { code: "INVALID_VALUE", input: { inputPath: { fieldPath: "unitCost" } } }] } }, 422);
    expect(t).toBe("Multiple errors occurred during the input validation. runSchedule.start: Start date must be in the future; unitCost: INVALID_VALUE");
  });
  it("falls back to the status", () => expect(linkedinErrorText(null, 500)).toBe("error 500"));
});
