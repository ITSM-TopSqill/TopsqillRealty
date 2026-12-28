import { describe, it, expect } from "vitest";
import { isSellerAd, keywordsForCreative } from "../src/ads/runner";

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
