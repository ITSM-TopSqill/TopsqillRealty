import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { fieldGroupForIndustry, validateListingFields, businessListingContextText, FIELD_GROUPS } from "../src/business/listing-fields";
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

function makeService(opts: { business?: Record<string, unknown> | null; existing?: Record<string, unknown> | null }) {
  const calls: unknown[] = [];
  const read = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => {
            calls.push(1);
            // First lookup is always the owned-business check in these tests.
            if (calls.length === 1) return Promise.resolve(opts.business ? [opts.business] : []);
            return Promise.resolve(opts.existing ? [opts.existing] : []);
          },
        }),
      }),
    }),
  };
  const db = { insert: () => ({ values: (v: Record<string, unknown>) => ({ returning: () => Promise.resolve([{ id: "bl1", ...v }]) }) }) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new BusinessListingsService(db as any, read as any);
}

describe("BusinessListingsService.create", () => {
  it("rejects when the business can't be found for this owner", async () => {
    const svc = makeService({ business: null });
    await expect(svc.create("u1", { businessId: "b1", name: "Air Max Trainer", fields: {} })).rejects.toThrow();
  });

  it("rejects an empty name", async () => {
    const svc = makeService({ business: { id: "b1", ownerId: "u1", industryId: "ecommerce_general" } });
    await expect(svc.create("u1", { businessId: "b1", name: "   ", fields: { priceInr: 10, stockStatus: "in_stock" } })).rejects.toThrow(/name/i);
  });

  it("derives the field group from the business's industry and validates against it", async () => {
    const svc = makeService({ business: { id: "b1", ownerId: "u1", industryId: "coaching_edtech" } });
    await expect(svc.create("u1", { businessId: "b1", name: "Spoken English Bootcamp", fields: { mode: "online" } })).rejects.toThrow(/Fee.*required/i);
  });

  it("saves a well-formed listing with the derived field group", async () => {
    const svc = makeService({ business: { id: "b1", ownerId: "u1", industryId: "coaching_edtech" } });
    const row = await svc.create("u1", { businessId: "b1", name: "Spoken English Bootcamp", fields: { feeInr: 4999, mode: "online" } });
    expect(row.fieldGroup).toBe("course");
    expect((row.fields as Record<string, unknown>).feeInr).toBe(4999);
  });
});
