import { describe, it, expect } from "vitest";
import { cityKey, rankJobs, rankBuyers, rankPeople } from "../src/feed/home-rank";

const day = (n: number) => new Date(2026, 11, n);

describe("home right column ranking", () => {
  it("treats the two names of a city as one", () => {
    expect(cityKey(" Gurugram ")).toBe(cityKey("Gurgaon"));
    expect(cityKey("Bangalore")).toBe(cityKey("Bengaluru"));
  });

  it("puts a matching job first, then a local one, then the newest", () => {
    const job = (id: string, title: string, city: string, d: number) => ({ id, title, city, category: "Operations", skills: [] as string[], createdAt: day(d) });
    const out = rankJobs({ city: "Gurugram", headline: "Real estate seller", specialties: [] },
      [job("new-far", "Driver", "Pune", 20), job("local", "Cook", "Gurgaon", 5), job("match", "Real Estate Advisor", "Delhi", 1)]);
    expect(out.map((o) => o.job.id)).toEqual(["match", "local", "new-far"]);
    expect(out.map((o) => o.reason)).toEqual(["match", "city", "other"]);
  });

  it("ranks buyers by what I sell, then city, then date", () => {
    const b = (id: string, sector: string, city: string | null, d: number) => ({ id, sector, city, createdAt: day(d) });
    const out = rankBuyers("Gurgaon", new Set(["food"]), [b("far", "automotive", "Pune", 9), b("anywhere", "ecommerce", null, 3), b("here", "automotive", "Gurugram", 2), b("mine", "food", "Pune", 1)]);
    expect(out.map((o) => o.buyer.id)).toEqual(["mine", "here", "anywhere", "far"]);
  });

  it("suggests people from my city with shared specialties first", () => {
    const p = (id: string, city: string, specialties: string[]) => ({ id, city, specialties, interests: [] as string[], kycVerified: false });
    const out = rankPeople({ city: "Noida", specialties: ["Resale"] }, [p("far", "Pune", []), p("local", "Noida", []), p("both", "Noida", ["resale homes"])]);
    expect(out.map((o) => o.person.id)).toEqual(["both", "local", "far"]);
  });
});
