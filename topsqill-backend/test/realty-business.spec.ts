import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { realtyBusinessFor } from "../src/business/realty-business";
import { isRealtyIndustry, industryById } from "../src/business/industries";
import { businessListingCreatives, ctaFor } from "../src/campaigns/business-creatives";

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
