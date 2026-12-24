import { describe, expect, it } from "vitest";
import { pickBusinesses, type Candidate, type Need } from "../src/business/requirement-matching";
import { guessIndustries } from "../src/business/requirement-understand";

const at = (ownerId: string, lat: number | null, lng: number | null, city = "Gurgaon", text = ""): Candidate =>
  ({ ownerId, city, text, locations: [{ city, lat, lng }] });
const need: Need = { industryId: "dental", city: "Gurgaon", lat: 28.42, lng: 77.05, speciality: null };

describe("who hears about a requirement", () => {
  it("takes those within 10 km, nearest first", () => {
    const r = pickBusinesses(need, [at("far", 28.6, 77.2), at("b", 28.46, 77.05), at("a", 28.43, 77.05)]);
    expect(r).toEqual({ ownerIds: ["a", "b"], reach: "within 10 km" });
  });

  it("widens to 25 km, then the city, else nobody", () => {
    expect(pickBusinesses(need, [at("x", 28.6, 77.05)]).reach).toBe("within 25 km");
    expect(pickBusinesses(need, [at("x", null, null, "Gurugram")]).reach).toBe("in the city");
    expect(pickBusinesses(need, [at("x", 19.07, 72.87, "Mumbai")])).toEqual({ ownerIds: [], reach: null });
  });

  it("puts the speciality first and lets online kinds be anywhere", () => {
    const r = pickBusinesses({ ...need, speciality: "braces" }, [at("near", 28.421, 77.05), at("braces", 28.45, 77.05, "Gurgaon", "Braces and aligners")]);
    expect(r.ownerIds).toEqual(["braces", "near"]);
    expect(pickBusinesses({ ...need, industryId: "saas" }, [at("m", 19.07, 72.87, "Mumbai")]).reach).toBe("anywhere in India");
  });

  it("guesses the kind from everyday words", () => {
    expect(guessIndustries("I need a dentist near Sector 56")).toEqual(["dental"]);
    expect(guessIndustries("tap leaking, need a plumber")).toEqual(["trade_services"]);
  });
});
