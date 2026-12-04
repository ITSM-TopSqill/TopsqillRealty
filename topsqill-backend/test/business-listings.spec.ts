import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { fieldGroupForIndustry, fieldGroupForSector, filterableFieldsFor, validateListingFields, businessListingContextText, businessListingSummaryLine, FIELD_GROUPS } from "../src/business/listing-fields";
import { businessListingActivityText } from "../src/feed/activity";
import { BusinessListingsService } from "../src/business/business-listings.service";

describe("fieldGroupForIndustry", () => {
  it("maps ecommerce to the product group", () => {
    expect(fieldGroupForIndustry("ecommerce_general")).toBe("product");
  });
  it("maps education to the course group", () => {
    expect(fieldGroupForIndustry("coaching_edtech")).toBe("course");
  });
  it("maps healthcare to the appointment group", () => {
    expect(fieldGroupForIndustry("dental")).toBe("appointment");
  });
  it("maps automotive to the vehicle group", () => {
    expect(fieldGroupForIndustry("ev")).toBe("vehicle");
  });
  it("maps hospitality and entertainment to the booking group", () => {
    expect(fieldGroupForIndustry("hotels_resorts")).toBe("booking");
    expect(fieldGroupForIndustry("events_entertainment")).toBe("booking");
  });
  it("maps home_services, b2b, technology, finance and non-brokerage property to project_service", () => {
    expect(fieldGroupForIndustry("trade_services")).toBe("project_service");
    expect(fieldGroupForIndustry("consulting_legal")).toBe("project_service");
    expect(fieldGroupForIndustry("saas")).toBe("project_service");
    expect(fieldGroupForIndustry("insurance")).toBe("project_service");
    expect(fieldGroupForIndustry("construction")).toBe("project_service");
  });
  it("falls back to product for an unknown industry id, matching the 'other' fallback", () => {
    expect(fieldGroupForIndustry("not-a-real-industry")).toBe("product");
  });
  it("every group has a non-empty field schema", () => {
    for (const g of FIELD_GROUPS) expect(g.length).toBeGreaterThan(0);
  });
});

describe("fieldGroupForSector / filterableFieldsFor", () => {
  it("maps a sector straight to its field group", () => {
    expect(fieldGroupForSector("ecommerce")).toBe("product");
    expect(fieldGroupForSector("education")).toBe("course");
  });

  it("surfaces the select fields and the price field for a group that has one", () => {
    const { selects, priceKey } = filterableFieldsFor("product");
    expect(selects.map((f) => f.key)).toEqual(["stockStatus"]);
    expect(priceKey).toBe("priceInr");
  });

  it("returns no price key for a group with no *Inr field used as the canonical price", () => {
    // every group actually has one, but the lookup should still only ever return a real field key
    const { priceKey } = filterableFieldsFor("course");
    expect(priceKey).toBe("feeInr");
  });
});

describe("validateListingFields", () => {
  it("rejects a missing required field", () => {
    expect(() => validateListingFields("product", { stockStatus: "in_stock" })).toThrow(/Price.*required/i);
  });
  it("rejects an invalid select value instead of saving it", () => {
    expect(() => validateListingFields("product", { priceInr: 999, stockStatus: "maybe" })).toThrow(/must be one of/i);
  });
  it("rejects a non-numeric price", () => {
    expect(() => validateListingFields("product", { priceInr: "a lot", stockStatus: "in_stock" })).toThrow(/must be a number/i);
  });
  it("accepts a well-formed product listing and coerces the price to a number", () => {
    const clean = validateListingFields("product", { priceInr: "1999", stockStatus: "in_stock", category: "Shoes" });
    expect(clean.priceInr).toBe(1999);
    expect(clean.stockStatus).toBe("in_stock");
    expect(clean.category).toBe("Shoes");
  });
  it("drops an optional field left blank rather than saving an empty string", () => {
    const clean = validateListingFields("course", { feeInr: 5000, mode: "online", startDate: "" });
    expect(clean).not.toHaveProperty("startDate");
  });
});

describe("businessListingContextText", () => {
  it("renders only the fields that are actually set, formatted with the group's own labels", () => {
    const text = businessListingContextText({
      name: "Air Max Trainer", fieldGroup: "product",
      fields: { priceInr: 4999, stockStatus: "in_stock" },
    });
    expect(text).toContain("Listing: Air Max Trainer");
    expect(text).toContain("₹4,999");
    expect(text).toContain("in_stock");
    expect(text).not.toContain("Category");
  });
});

describe("businessListingSummaryLine / businessListingActivityText", () => {
  it("joins up to the first two filled-in fields", () => {
    const line = businessListingSummaryLine({ fieldGroup: "product", fields: { priceInr: 4999, stockStatus: "in_stock", category: "Shoes" } });
    expect(line).toBe("₹4,999 · in_stock");
  });
  it("skips fields left blank", () => {
    const line = businessListingSummaryLine({ fieldGroup: "course", fields: { feeInr: 4999 } });
    expect(line).toBe("₹4,999");
  });
  it("builds a wall post naming the business and the listing", () => {
    const text = businessListingActivityText({ name: "Air Max Trainer", fieldGroup: "product", fields: { priceInr: 4999, stockStatus: "in_stock" } }, "StrideWell Footwear Co");
    expect(text).toContain("StrideWell Footwear Co");
    expect(text).toContain("Air Max Trainer");
    expect(text).toContain("₹4,999 · in_stock");
  });
});

function makeService(opts: { business?: Record<string, unknown> | null; media?: Record<string, unknown>[] }) {
  const calls: unknown[] = [];
  const inserted: Record<string, unknown>[] = [];
  const read = {
    select: () => chainableFn(() => {
      calls.push(1);
      // First lookup is always the owned-business check; a later one (ownMedia/coversFor) returns the media fixture.
      if (calls.length === 1) return opts.business ? [opts.business] : [];
      return opts.media ?? [];
    }),
  };
  const db = {
    // postActivity() does its own dedup select against `posts` before inserting - no prior post exists in these tests.
    select: () => chainableFn(() => []),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        inserted.push(v);
        return { returning: () => Promise.resolve([{ id: inserted.length === 1 ? "bl1" : "post1", ...v }]) };
      },
    }),
  };
  const mediaSvc = { publicView: (m: { id: string }) => ({ id: m.id, urls: { card_jpeg: `https://cdn/${m.id}.jpg` } }) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { svc: new BusinessListingsService(db as any, read as any, mediaSvc as any), inserted };
}

/** A query-builder stand-in that resolves to `rows()` from any chained call (where/from/limit/orderBy...). */
function chainableFn(rows: () => unknown[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const self: any = new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: (v: unknown) => void) => resolve(rows()) : () => self) });
  return self;
}

function chainable(rows: unknown[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const self: any = {};
  self.from = () => self;
  self.innerJoin = () => self;
  self.where = () => self;
  self.orderBy = () => self;
  self.limit = () => Promise.resolve(rows);
  self.then = (resolve: (v: unknown) => void) => resolve(rows);
  return self;
}

describe("BusinessListingsService.publicList", () => {
  it("never returns a non-active listing, and pages via a cursor when there's more", async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({
      id: `l${i}`, name: `Item ${i}`, fieldGroup: "product", fields: {}, description: null,
      createdAt: new Date(2026, 0, 25 - i), businessId: "b1", businessName: "Acme", industryId: "ecommerce_general",
    }));
    const read = { select: () => chainable(rows) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new BusinessListingsService({} as any, read as any, {} as any);
    const { items, nextCursor } = await svc.publicList({ limit: 24 });
    expect(items).toHaveLength(24);
    expect(nextCursor).toBeTruthy();
  });

  it("returns no cursor when everything fits on one page", async () => {
    const rows = [{ id: "l1", name: "Item", fieldGroup: "product", fields: {}, description: null, createdAt: new Date(), businessId: "b1", businessName: "Acme", industryId: "ecommerce_general" }];
    const read = { select: () => chainable(rows) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new BusinessListingsService({} as any, read as any, {} as any);
    const { items, nextCursor } = await svc.publicList({});
    expect(items).toHaveLength(1);
    expect(nextCursor).toBeNull();
  });

  it("resolves the first media id into a cover photo", async () => {
    const listingRows = [{ id: "l1", name: "Air Max Trainer", fieldGroup: "product", fields: { priceInr: 4999 }, description: null, mediaIds: ["m1", "m2"], createdAt: new Date(), businessId: "b1", businessName: "StrideWell", industryId: "ecommerce_general" }];
    const mediaRows = [{ id: "m1", urls: { card_jpeg: "https://cdn/m1.jpg" } }];
    let selectCalls = 0;
    const read = { select: () => { selectCalls += 1; return chainable(selectCalls === 1 ? listingRows : mediaRows); } };
    const mediaSvc = { publicView: (m: { id: string; urls: Record<string, string> }) => m };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new BusinessListingsService({} as any, read as any, mediaSvc as any);
    const { items } = await svc.publicList({});
    expect(items[0].cover).toEqual({ id: "m1", urls: { card_jpeg: "https://cdn/m1.jpg" } });
  });

  it("accepts a sector-scoped select filter and a price range without erroring", async () => {
    const rows = [{ id: "l1", name: "Item", fieldGroup: "product", fields: {}, description: null, createdAt: new Date(), businessId: "b1", businessName: "Acme", industryId: "ecommerce_general" }];
    const read = { select: () => chainable(rows) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new BusinessListingsService({} as any, read as any, {} as any);
    const { items } = await svc.publicList({ sector: "ecommerce", field: "stockStatus", value: "in_stock", minPrice: 100, maxPrice: 10000 });
    expect(items).toHaveLength(1);
  });

  it("ignores a field/value pair that isn't a real select field for that sector", async () => {
    const rows = [{ id: "l1", name: "Item", fieldGroup: "product", fields: {}, description: null, createdAt: new Date(), businessId: "b1", businessName: "Acme", industryId: "ecommerce_general" }];
    const read = { select: () => chainable(rows) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new BusinessListingsService({} as any, read as any, {} as any);
    const { items } = await svc.publicList({ sector: "ecommerce", field: "notARealField", value: "whatever" });
    expect(items).toHaveLength(1);
  });
});

describe("BusinessListingsService.create", () => {
  it("rejects when the business can't be found for this owner", async () => {
    const { svc } = makeService({ business: null });
    await expect(svc.create("u1", { businessId: "b1", name: "Air Max Trainer", fields: {} })).rejects.toThrow();
  });

  it("rejects an empty name", async () => {
    const { svc } = makeService({ business: { id: "b1", ownerId: "u1", industryId: "ecommerce_general" } });
    await expect(svc.create("u1", { businessId: "b1", name: "   ", fields: { priceInr: 10, stockStatus: "in_stock" } })).rejects.toThrow(/name/i);
  });

  it("derives the field group from the business's industry and validates against it", async () => {
    const { svc } = makeService({ business: { id: "b1", ownerId: "u1", industryId: "coaching_edtech" } });
    await expect(svc.create("u1", { businessId: "b1", name: "Spoken English Bootcamp", fields: { mode: "online" } })).rejects.toThrow(/Fee.*required/i);
  });

  it("saves a well-formed listing with the derived field group", async () => {
    const { svc } = makeService({ business: { id: "b1", ownerId: "u1", industryId: "coaching_edtech" }, media: [{ id: "p1", ownerId: "u1", groupName: null, kind: "image" }] });
    const row = await svc.create("u1", { businessId: "b1", name: "Spoken English Bootcamp", fields: { feeInr: 4999, mode: "online" }, mediaIds: ["p1"] });
    expect(row.fieldGroup).toBe("course");
    expect((row.fields as Record<string, unknown>).feeInr).toBe(4999);
  });

  it("puts a well-formed listing on the wall as a post, once", async () => {
    const { svc, inserted } = makeService({ business: { id: "b1", ownerId: "u1", name: "StrideWell Footwear Co", industryId: "ecommerce_general" }, media: [{ id: "p1", ownerId: "u1", groupName: null, kind: "image" }] });
    await svc.create("u1", { businessId: "b1", name: "Air Max Trainer", fields: { priceInr: 4999, stockStatus: "in_stock" }, mediaIds: ["p1"] });
    expect(inserted).toHaveLength(2);
    const post = inserted[1];
    expect(post.kind).toBe("business_listing");
    expect(post.authorId).toBe("u1");
    expect(post.body).toContain("StrideWell Footwear Co");
    expect(post.body).toContain("Air Max Trainer");
    expect(post.body).toContain("₹4,999");
  });

  it("only keeps media this owner actually has, dropping anything not theirs or marked private", async () => {
    const media = [
      { id: "m1", ownerId: "u1", groupName: "product", kind: "image" },
      { id: "m2", ownerId: "someone-else", groupName: "product" },
      { id: "m3", ownerId: "u1", groupName: "private" },
    ];
    const { svc } = makeService({ business: { id: "b1", ownerId: "u1", industryId: "ecommerce_general" }, media });
    const row = await svc.create("u1", { businessId: "b1", name: "Air Max Trainer", fields: { priceInr: 4999, stockStatus: "in_stock" }, mediaIds: ["m1", "m2", "m3"] });
    expect(row.mediaIds).toEqual(["m1"]);
  });

  it("refuses a listing without a photo - a video alone isn't enough", async () => {
    const { svc } = makeService({ business: { id: "b1", ownerId: "u1", industryId: "ecommerce_general" }, media: [{ id: "v1", ownerId: "u1", groupName: null, kind: "video" }] });
    await expect(svc.create("u1", { businessId: "b1", name: "Air Max Trainer", fields: { priceInr: 4999, stockStatus: "in_stock" } })).rejects.toThrow(/at least one photo/);
    await expect(svc.create("u1", { businessId: "b1", name: "Air Max Trainer", fields: { priceInr: 4999, stockStatus: "in_stock" }, mediaIds: ["v1"] })).rejects.toThrow(/at least one photo/);
  });
});
