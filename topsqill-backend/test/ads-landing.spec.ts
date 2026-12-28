import { describe, it, expect } from "vitest";
import { isSellerAd, keywordsForCreative } from "../src/ads/runner";
import { adPageFields, adPageAnswers } from "../src/ads/ad-page";

describe("Google keywords for a creative campaign", () => {
  it("searches for owners when the ad is about selling", () => {
    const c = { name: "Want to sell your flat in Noida?", city: "Noida", goal: "Qualified buyers", creatives: {} };
    expect(isSellerAd(c)).toBe(true);
    expect(keywordsForCreative(c, true)).toContain("sell flat in noida");
    expect(keywordsForCreative(c, true).join(" ")).not.toContain("homes in");
  });
  it("keeps buyer searches for other property ads", () => {
    const c = { name: "New homes in Noida", city: "Noida", goal: "Qualified buyers", creatives: {} };
    expect(isSellerAd(c)).toBe(false);
    expect(keywordsForCreative(c, true)).toContain("homes in noida");
  });
});

describe("the ad page's form", () => {
  const c = { name: "Sell your flat in Noida", creatives: {}, business_id: "b", industry_id: "real_estate_broker",
    advanced: { form: { extraFields: ["CITY"], questions: [{ label: "Registered flat?", options: ["Yes", "No"] }] } } };
  it("asks what the campaign's form asks, with the default when question", () => {
    expect(adPageFields(c).map((f) => f.label)).toEqual(["When are you planning to sell/buy?", "City", "Registered flat?"]);
  });
  it("keeps only asked questions and offered choices", () => {
    expect(adPageAnswers(adPageFields(c), { q1: "Maybe", city: "Noida", other: "x" })).toEqual({ city: "Noida" });
    expect(adPageAnswers(adPageFields(c), { q1: "Yes" })).toEqual({ q1: "Yes" });
  });
});
