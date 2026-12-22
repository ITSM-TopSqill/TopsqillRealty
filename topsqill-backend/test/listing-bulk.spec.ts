import { describe, it, expect } from "vitest";
import { parseCsv, mapRow } from "../src/business/listing-bulk.service";

describe("listing import: CSV", () => {
  it("handles quoted cells, commas and new lines inside quotes, and a BOM", () => {
    const rows = parseCsv('\uFEFFname,description,price\r\n"Air Max, Blue","Line one\nLine two","₹1,299"\n');
    expect(rows).toEqual([["name", "description", "price"], ["Air Max, Blue", "Line one\nLine two", "₹1,299"]]);
  });
  it("skips blank lines", () => {
    expect(parseCsv("a,b\n\n1,2\n\n")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("listing import: mapping a row", () => {
  it("maps headers to a product's fields, reads prices, and flags what is missing", () => {
    const ok = mapRow("product", { Name: "Trainer", "Price (INR)": "₹2,499", Availability: "In Stock", Description: "Light" });
    expect(ok.issues).toEqual([]);
    expect(ok.item).toMatchObject({ name: "Trainer", description: "Light" });
    expect(ok.item.fields).toMatchObject({ priceInr: 2499, stockStatus: "in_stock" });

    const bad = mapRow("product", { name: "Mug", priceInr: "about ten", availability: "sold out" });
    expect(bad.issues.some((i) => /not a number/.test(i))).toBe(true);
    expect(bad.issues.some((i) => /not one of/.test(i))).toBe(true);
  });
  it("chooses a pricing type from the price when the sheet has none", () => {
    const priced = mapRow("project_service", { name: "Site visit", "Price (INR)": "5000" });
    expect(priced.issues).toEqual([]);
    expect(priced.item.fields).toMatchObject({ priceInr: 5000, priceType: "fixed" });
    const quote = mapRow("project_service", { name: "Custom build" });
    expect(quote.issues).toEqual([]);
    expect(quote.item.fields).toMatchObject({ priceType: "quote_on_request" });
  });
  it("flags a fixed or starting-from price with no amount", () => {
    const r = mapRow("project_service", { name: "Logo design", "Pricing": "fixed", "Price (INR)": "twelve thousand" });
    expect(r.issues.some((i) => /not a number/.test(i))).toBe(true);
    const noAmount = mapRow("project_service", { name: "Logo design", "Pricing": "starting from" });
    expect(noAmount.issues).toContain("A price is needed for fixed or starting-from pricing");
    expect(mapRow("project_service", { name: "Retainer", "Pricing": "quote on request" }).issues).toEqual([]);
  });
  it("flags a row with no name", () => {
    expect(mapRow("product", { priceInr: "100", stockStatus: "in_stock" }).issues).toContain("Name is missing");
  });
});
