import { describe, it, expect } from "vitest";
import { industryContextText, messagingAnglesFor } from "../src/business/industries";
import { recommendedTemplatesFor, STRATEGY_TEMPLATES } from "../src/competitive-intelligence/strategy";

const VALID_IDS = new Set(STRATEGY_TEMPLATES.map((t) => t.id));

describe("industryContextText", () => {
  it("surfaces the real label, objectives and conversion events for a known industry, not just a bare id", () => {
    const text = industryContextText("ecommerce_general");
    expect(text).toMatch(/Online store/i);
    expect(text).toMatch(/Purchases/);
    expect(text).toContain("ecommerce sector");
  });

  it("falls back to 'other' for an unrecognised industry id, rather than throwing", () => {
    const text = industryContextText("not-a-real-industry");
    expect(text).toMatch(/Other \/ not listed/i);
  });

  it("flags the ad-policy note only for sensitive industries", () => {
    expect(industryContextText("insurance")).toMatch(/ad-policy restrictions/i);
    expect(industryContextText("ecommerce_general")).not.toMatch(/ad-policy restrictions/i);
  });

  it("includes sector-specific messaging angles from the spec's own per-vertical examples (Module 14)", () => {
    expect(industryContextText("ecommerce_general")).toMatch(/bundles/i);
    expect(industryContextText("saas")).toMatch(/trial/i);
    expect(industryContextText("hospitals_clinics")).toMatch(/never implied diagnoses/i);
  });
});

describe("messagingAnglesFor", () => {
  it("falls back to the 'other' list for an unrecognised industry", () => {
    expect(messagingAnglesFor("not-a-real-industry")).toEqual(messagingAnglesFor("other"));
  });
});

describe("recommendedTemplatesFor", () => {
  it("returns only real strategy template ids", () => {
    for (const sector of ["property", "ecommerce", "b2b", "healthcare", "unknown_sector"]) {
      for (const id of recommendedTemplatesFor(sector)) expect(VALID_IDS.has(id)).toBe(true);
    }
  });

  it("gives b2b businesses the b2b template first", () => {
    expect(recommendedTemplatesFor("b2b")[0]).toBe("b2b");
  });

  it("falls back to the 'other' priority list for an unknown sector", () => {
    expect(recommendedTemplatesFor("unknown_sector")).toEqual(recommendedTemplatesFor("other"));
  });
});
