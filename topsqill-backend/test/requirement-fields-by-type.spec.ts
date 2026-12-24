import { describe, expect, it } from "vitest";
import { INDUSTRIES } from "../src/business/industries";
import { cleanIndustryFields, requirementDetails, INDUSTRY_REQUIREMENT_FIELDS } from "../src/business/requirement-industry-fields";
import { openDays, expiryDate, isExpired } from "../src/business/requirement-expiry";

describe("a form for each kind of business", () => {
  it("covers every kind except property, each starting with the need", () => {
    for (const i of INDUSTRIES.filter((x) => x.sector !== "realty")) {
      const fields = INDUSTRY_REQUIREMENT_FIELDS[i.id];
      expect(fields?.[0], i.id).toMatchObject({ key: "need", required: true });
      expect(new Set(fields.map((f) => f.key)).size, i.id).toBe(fields.length);
      expect(fields.length, i.id).toBeGreaterThan(2);
    }
  });

  it("keeps only known fields with real choices", () => {
    const ok = cleanIndustryFields("dental", { need: "Braces", treatment: "Braces or aligners, Cleaning", age: "12", junk: "x" });
    expect(ok).toEqual({ clean: { need: "Braces", treatment: "Braces or aligners, Cleaning", age: 12 }, problems: [] });
    expect(requirementDetails("dental", ok.clean).map((d) => d.label)).toEqual(["Treatment", "Patient's age"]);
    expect(cleanIndustryFields("dental", { patient: "My dog" }).problems).toHaveLength(2);
  });
});

describe("expiry", () => {
  it("ends urgent needs sooner, unless the poster chooses", () => {
    expect(openDays("Immediately")).toBe(15);
    expect(openDays("Immediately", 60)).toBe(60);
    const at = new Date("2026-01-01T00:00:00Z");
    expect(isExpired({ expiresAt: expiryDate(7, at) }, new Date("2026-01-07T00:00:00Z"))).toBe(false);
    expect(isExpired({ expiresAt: expiryDate(7, at) }, new Date("2026-01-09T00:00:00Z"))).toBe(true);
  });
});
