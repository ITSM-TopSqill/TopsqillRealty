import { describe, it, expect } from "vitest";
import { cleanAudience, targetingCriteria, countQuery, widerAudience, describeAudience, rulesAudience, isNarrowed } from "../src/ads/linkedin-audience";

describe("LinkedIn audience", () => {
  it("cleans input: unknown ids dropped, sorted, deduped", () => {
    const a = cleanAudience({ jobFunctions: [12, 2, 2, 99, "x"], seniorities: [6, 5], staffSizes: ["201-500", "51-200", "nope"], why: "  ok " });
    expect(a).toEqual({ jobFunctions: [2, 12], seniorities: [5, 6], staffSizes: ["51-200", "201-500"], why: "ok" });
    expect(isNarrowed(cleanAudience(null))).toBe(false);
  });

  it("builds targetingCriteria with every facet ANDed", () => {
    const t = targetingCriteria(["urn:li:geo:1"], { jobFunctions: [2], seniorities: [5], staffSizes: ["1", "51-200", "10001+"] });
    const and = t.include.and.map((x) => Object.entries(x.or)[0]);
    expect(and).toEqual([
      ["urn:li:adTargetingFacet:locations", ["urn:li:geo:1"]],
      ["urn:li:adTargetingFacet:jobFunctions", ["urn:li:function:2"]],
      ["urn:li:adTargetingFacet:seniorities", ["urn:li:seniority:5"]],
      ["urn:li:adTargetingFacet:staffCountRanges", ["urn:li:staffCountRange:(1,1)", "urn:li:staffCountRange:(51,200)", "urn:li:staffCountRange:(10001,2147483647)"]],
    ]);
    expect(targetingCriteria(["urn:li:geo:1"], null).include.and).toHaveLength(1);
  });

  it("encodes the audience count query in Rest.li syntax", () => {
    const q = countQuery(["urn:li:geo:1"], { jobFunctions: [2], seniorities: [], staffSizes: ["51-200"] });
    expect(q).toBe("q=targetingCriteriaV2&targetingCriteria=(include:(and:List(" +
      "(or:(urn%3Ali%3AadTargetingFacet%3Alocations:List(urn%3Ali%3Ageo%3A1)))," +
      "(or:(urn%3Ali%3AadTargetingFacet%3AjobFunctions:List(urn%3Ali%3Afunction%3A2)))," +
      "(or:(urn%3Ali%3AadTargetingFacet%3AstaffCountRanges:List(urn%3Ali%3AstaffCountRange%3A%2851%2C200%29))))))");
  });

  it("widens company size, then seniority, then job function", () => {
    let a = { jobFunctions: [2], seniorities: [5], staffSizes: ["51-200" as const] };
    const steps: string[] = [];
    for (let w = widerAudience(a); w; w = widerAudience(a)) { steps.push(w.dropped); a = w.audience as typeof a; }
    expect(steps).toEqual(["company size", "seniority", "job function"]);
    expect(isNarrowed(a)).toBe(false);
  });

  it("describes the audience in plain words", () => {
    expect(describeAudience({ jobFunctions: [2, 12], seniorities: [5, 6], staffSizes: ["51-200"] })).toBe("Manager, Director in Administrative, Human Resources at companies of 51-200 staff");
    expect(describeAudience(null)).toBe("Everyone on LinkedIn in the campaign's area");
  });

  it("rules pick sensible audiences without AI", () => {
    expect(rulesAudience({ text: "Breakfast pastry platter for offices" }).jobFunctions).toContain(12);
    expect(rulesAudience({ text: "Office space for lease, Andheri", property: true }).seniorities).toContain(6);
    const home = rulesAudience({ text: "3 BHK flat", property: true });
    expect(home.jobFunctions).toEqual([]);
    expect(home.seniorities.length).toBeGreaterThan(0);
  });
});

describe("trimWords", () => {
  it("leaves short text alone", async () => {
    const { trimWords } = await import("../src/ads/linkedin-audience");
    expect(trimWords("Short sentence.", 240)).toBe("Short sentence.");
  });
  it("cuts at the last whole word, not mid-word", async () => {
    const { trimWords } = await import("../src/ads/linkedin-audience");
    const out = trimWords("word ".repeat(100), 240);
    expect(out.length).toBeLessThanOrEqual(240);
    expect(out.endsWith("wor")).toBe(false);
    expect(out.endsWith("word")).toBe(true);
  });
});
