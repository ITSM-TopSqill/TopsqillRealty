import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { realtyBusinessFor } from "../src/business/realty-business";
import { isRealtyIndustry, industryById } from "../src/business/industries";
import { businessListingCreatives, ctaFor, fit, fitCreatives, businessForecast } from "../src/campaigns/business-creatives";

function fakeDb(selects: unknown[][]) {
  const inserted: Record<string, unknown>[] = [];
  const chain = (rows: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const self: any = new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: (v: unknown) => void) => resolve(rows) : () => self) });
    return self;
  };
  const db = {
    select: () => chain(selects.shift() ?? []),
    insert: () => ({ values: (v: Record<string, unknown>) => { inserted.push(v); return { returning: () => Promise.resolve([{ id: v.id }]) }; } }),
  };
  return { db, inserted };
}

describe("real estate is a business sector like any other", () => {
  it("has its own industries in the realty sector", () => {
    expect(isRealtyIndustry("real_estate_agency")).toBe(true);
    expect(isRealtyIndustry("real_estate_developer")).toBe(true);
    expect(isRealtyIndustry("bakery")).toBe(false);
    expect(isRealtyIndustry(null)).toBe(false);
  });

  it("uses the member's existing real estate business", async () => {
    const { db, inserted } = fakeDb([[{ id: "re1" }]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await realtyBusinessFor(db as any, "u1")).toBe("re1");
    expect(inserted).toEqual([]);
  });

  it("creates one, named and typed after the member, when they have none", async () => {
    const { db, inserted } = fakeDb([[], [{ name: "Ravi", type: "builder", city: "Pune" }]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const id = await realtyBusinessFor(db as any, "u1");
    expect(id).toBeTruthy();
    expect(inserted[0]).toMatchObject({ ownerId: "u1", name: "Ravi Real Estate", industryId: "real_estate_developer", city: "Pune" });
  });

  it("doesn't create one when asked not to", async () => {
    const { db, inserted } = fakeDb([[]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await realtyBusinessFor(db as any, "u1", null, false)).toBeNull();
    expect(inserted).toEqual([]);
  });

  it("refuses a named business that isn't the member's real estate business", async () => {
    const { db } = fakeDb([[{ id: "b1", industryId: "bakery" }]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(realtyBusinessFor(db as any, "u1", "b1")).rejects.toThrow(/real estate businesses/);
  });
});

describe("ad copy for a business listing", () => {
  it("ends with the call to action that fits the industry", () => {
    expect(ctaFor(industryById("real_estate_agency")).cta).toBe("Book a site visit");
    expect(ctaFor(null).cta).toBe("Enquire now");
  });

  it("uses only what the seller wrote: name, price, description, city", () => {
    const ad = businessListingCreatives({
      businessName: "Test Pastry Co", city: "Mumbai", industry: null,
      listing: { name: "Black Forest Cake", description: "Fresh cream and cherries. Eggless option.", priceInr: 1850, facts: ["Serves 15"] },
    });
    expect(ad.headlines[0]).toBe("Black Forest Cake | ₹1,850");
    expect(ad.primaryTexts[0]).toContain("Fresh cream and cherries.");
    expect(ad.whatsappTemplate).toContain("{{1}}");
    expect(ad.headlines.every((h) => h.length <= 40)).toBe(true);
    expect(ad.googleAd.headlines.every((h) => h.length <= 30)).toBe(true);
  });
});


describe("ads that fit every platform", () => {
  it("cuts text at a word boundary, never mid-word", () => {
    expect(fit("Bestselling celebration cake, 1.5 kg at ₹1,850. Custom message on a chocolate plaque. Order now please", 90).length).toBeLessThanOrEqual(90);
    expect(fit("Black Forest Cake Mumbai Fresh", 20)).toBe("Black Forest Cake");
    expect(fit("short", 30)).toBe("short");
  });

  it("holds AI copy to Meta's and Google's limits", () => {
    const long = "x ".repeat(200);
    const cr = fitCreatives({ headlines: [long, long, long, long], primaryTexts: [long], googleAd: { headlines: [long], descriptions: [long] } });
    expect(cr.headlines).toHaveLength(3);
    expect((cr.headlines as string[]).every((h) => h.length <= 40)).toBe(true);
    expect((cr.primaryTexts as string[])[0].length).toBeLessThanOrEqual(280);
    const g = cr.googleAd as { headlines: string[]; descriptions: string[] };
    expect(g.headlines[0].length).toBeLessThanOrEqual(30);
    expect(g.descriptions[0].length).toBeLessThanOrEqual(90);
  });
});

describe("forecast for a business campaign", () => {
  it("turns a budget into reach, leads and cost per lead, by sector", () => {
    const f = businessForecast(6000, "hospitality");
    expect(f.reach).toBeGreaterThan(10000);
    expect(f.leads).toBeGreaterThan(0);
    expect(f.costPerLead).toBe(Math.round(6000 / f.leads));
    expect(f.qualified).toBeLessThanOrEqual(f.leads);
  });

  it("expects pricier leads for B2B than for a cafe", () => {
    expect(businessForecast(10000, "b2b").costPerLead).toBeGreaterThan(businessForecast(10000, "hospitality").costPerLead);
  });

  it("never forecasts zero leads", () => {
    expect(businessForecast(500, "finance").leads).toBeGreaterThanOrEqual(1);
  });
});
