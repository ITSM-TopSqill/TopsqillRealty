import { describe, it, expect } from "vitest";
import { brochurePrompt, cleanBrochure, ruleBrochure } from "../src/business/brochure";

const biz = { name: "Sweet Crumbs", industryLabel: "Bakery & cafe", description: "Home bakery for custom cakes.", products: "Birthday cakes, cupcakes",
  targetSegments: "Families", geographicMarkets: "Bandra, Khar", city: "Mumbai", foundedYear: 2019 };

describe("business brochure", () => {
  it("keeps only known listing ids, trims text and caps lists", () => {
    const b = cleanBrochure({
      headline: "  Cakes   made fresh  ", highlights: ["a", "", "b", "c", "d", "e", "f", "g"],
      offerings: [{ title: "Cupcakes", text: "Box of 6", listingId: "L1" }, { title: "Fake", text: "", listingId: "nope" }, { title: "", text: "dropped" }],
      theme: "neon",
    }, ["L1"]);
    expect(b.headline).toBe("Cakes made fresh");
    expect(b.highlights).toHaveLength(6);
    expect(b.offerings).toEqual([{ title: "Cupcakes", text: "Box of 6", listingId: "L1" }, { title: "Fake", text: "" }]);
    expect(b.theme).toBe("brand");
    expect(b.cta.title).toBe("Get in touch");
  });

  it("an edit changes only the parts sent", () => {
    const base = { ...cleanBrochure(ruleBrochure(biz, []), []), source: "rules" as const, published: true, generatedAt: "", updatedAt: "" };
    const b = cleanBrochure({ tagline: "New line", theme: "midnight" }, [], base);
    expect(b.tagline).toBe("New line");
    expect(b.headline).toBe("Sweet Crumbs");
    expect(b.theme).toBe("midnight");
  });

  it("the plain version uses listings, or the products when there are none, and invents nothing", () => {
    const withListings = ruleBrochure(biz, [{ id: "L1", name: "Chocolate truffle cake", description: "1 kg" }]);
    expect(withListings.offerings).toEqual([{ title: "Chocolate truffle cake", text: "1 kg", listingId: "L1" }]);
    const noListings = ruleBrochure(biz, []);
    expect(noListings.offerings.map((o) => o.title)).toEqual(["Birthday cakes", "cupcakes"]);
    expect(noListings.highlights).toContain("Serving since 2019");
    expect(noListings.tagline).toBe("Bakery & cafe in Mumbai");
  });

  it("the AI prompt carries the facts and listing ids and forbids invented claims", () => {
    const p = brochurePrompt(biz, [{ id: "L1", name: "Cupcakes", description: null, summary: "₹600 · box of 6" }]);
    expect(p).toContain("Name: Sweet Crumbs");
    expect(p).toContain("id L1: Cupcakes - ₹600 · box of 6");
    expect(p).toMatch(/never invent/);
  });

  it("cleans vision, approach steps and capabilities", () => {
    const b = cleanBrochure({
      vision: "  Make IT simple  ", capabilities: ["Cloud", "", ...Array(12).fill("Security")],
      approach: [1, 2, 3, 4, 5, 6].map((n) => ({ title: `Step ${n}`, text: "x" })),
    }, []);
    expect(b.vision).toBe("Make IT simple");
    expect(b.capabilities).toHaveLength(10);
    expect(b.approach).toHaveLength(5);
    expect(brochurePrompt(biz, [])).toMatch(/"vision".*"capabilities".*"approach"/s);
    expect(ruleBrochure(biz, []).capabilities).toEqual(["Birthday cakes", "cupcakes"]);
  });
});
