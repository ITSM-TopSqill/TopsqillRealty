import { describe, it, expect } from "vitest";
import { FILTER_KINDS, LOCAL_KINDS } from "../src/feed/feed.service";

describe("feed tabs", () => {
  it("shows property and business posts under Listings and Requirements", () => {
    expect(FILTER_KINDS.listings).toEqual(["listing", "business_listing"]);
    expect(FILTER_KINDS.requirements).toEqual(["requirement", "business_requirement"]);
  });
  it("keeps local business posts in All", () => {
    expect(LOCAL_KINDS).toContain("business_listing");
    expect(LOCAL_KINDS).toContain("business_requirement");
    expect(LOCAL_KINDS).not.toContain("update");
  });
});
