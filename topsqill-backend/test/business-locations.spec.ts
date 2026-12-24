import { describe, expect, it } from "vitest";
import { cleanLocations } from "../src/business/locations";

describe("business locations", () => {
  it("drops empty and repeated places and keeps only whole pins", () => {
    expect(cleanLocations([
      { label: " Head office ", address: "1 MG Road", city: "Pune", lat: 18.5, lng: 73.8 },
      { address: "1 MG Road", city: "Pune", lat: 18.5, lng: 73.8 },
      { address: "", city: "" },
      { city: "Mumbai", lat: 19, lng: null },
      { city: "Delhi", lat: 999, lng: 77 },
    ])).toEqual([
      { label: "Head office", address: "1 MG Road", city: "Pune", lat: 18.5, lng: 73.8 },
      { label: "", address: "", city: "Mumbai", lat: null, lng: null },
      { label: "", address: "", city: "Delhi", lat: null, lng: null },
    ]);
  });

  it("keeps at most ten", () => {
    expect(cleanLocations(Array.from({ length: 15 }, (_, i) => ({ city: `City ${i}` })))).toHaveLength(10);
  });
});
