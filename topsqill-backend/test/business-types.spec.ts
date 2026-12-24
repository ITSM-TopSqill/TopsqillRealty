import { describe, expect, it } from "vitest";
import { businessTypesBySector, findBusinessType } from "../src/business/business-types";
import { INDUSTRIES } from "../src/business/industries";

describe("business sectors and types", () => {
  const sectors = businessTypesBySector();

  it("gives every industry at least one type, inside its own sector", () => {
    for (const industry of INDUSTRIES) {
      const sector = sectors.find((s) => s.id === industry.sector)!;
      expect(sector.types.some((t) => t.industryId === industry.id), industry.id).toBe(true);
    }
  });

  it("has no repeated type within a sector and always offers Other", () => {
    for (const s of sectors) {
      const names = s.types.map((t) => t.name);
      expect(new Set(names).size).toBe(names.length);
      expect(names).toContain("Other");
      expect(names.every((n) => n.length <= 80)).toBe(true);
    }
  });

  it("matches a type only with its own sector", () => {
    expect(findBusinessType("healthcare", "Dentist")?.industryId).toBe("dental");
    expect(findBusinessType("healthcare", "Neurosurgeon")?.industryId).toBe("hospitals_clinics");
    expect(findBusinessType("automotive", "Dentist")).toBeNull();
    expect(findBusinessType("healthcare", undefined)).toBeNull();
  });
});
