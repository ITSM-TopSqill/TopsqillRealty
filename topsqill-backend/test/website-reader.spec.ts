import { describe, expect, it } from "vitest";
import { addressBlocks, findWebsite, pagesToRead, placePages, uniquePictures } from "../src/business/website-reader";

describe("finding a website in what the member typed", () => {
  it("takes full links, www and bare domains", () => {
    expect(findWebsite("our site is https://sharma.in/shop.")).toBe("https://sharma.in/shop");
    expect(findWebsite("see www.sharmafurniture.com for details")).toBe("https://www.sharmafurniture.com");
    expect(findWebsite("sharma-furniture.co.in")).toBe("https://sharma-furniture.co.in");
  });

  it("ignores email addresses and ordinary text", () => {
    expect(findWebsite("write to sales@sharma.com")).toBeNull();
    expect(findWebsite("We make furniture in Pune. Orders welcome, e.g. wardrobes.")).toBeNull();
  });
});

describe("which other pages to read", () => {
  it("keeps about, product and contact pages of the same site only", () => {
    const html = ['<a href="/">Home</a>', '<a href="/about-us">About</a>', '<a href="https://www.shop.in/products">P</a>',
      '<a href="https://other.com/about">Other</a>', '<a href="/menu.pdf">Menu</a>', '<a href="/blog">Blog</a>', '<a href="/contact">C</a>'].join("");
    expect(pagesToRead(html, "https://shop.in/")).toEqual(["https://shop.in/contact", "https://shop.in/about-us", "https://www.shop.in/products"]);
  });
});

describe("one of each picture", () => {
  it("merges resized copies and keeps the original", () => {
    const urls = ["https://a.com/styles/hero/team-photo.jpg.webp?itok=1", "https://a.com/files/team-photo.jpg",
      "https://a.com/files/shop-front-1024x768.jpg", "https://a.com/files/shop-front.jpg", "https://a.com/img?id=1", "https://a.com/img?id=2"];
    expect(uniquePictures(urls.map((url) => ({ url, alt: "" }))).map((i) => i.url))
      .toEqual(["https://a.com/files/team-photo.jpg", "https://a.com/files/shop-front-1024x768.jpg", "https://a.com/img?id=1", "https://a.com/img?id=2"]);
  });
});

describe("finding addresses", () => {
  it("follows office pages, Indian ones first", () => {
    const html = '<a href="/en/about-us/locations">All</a><a href="/en/about-us/locations?country=India">India</a><a href="/blog">B</a><a href="https://other.com/offices">O</a>';
    expect(placePages([{ html, url: "https://a.com/contact" }], new Set())).toEqual(["https://a.com/en/about-us/locations?country=India", "https://a.com/en/about-us/locations"]);
  });

  it("keeps the lines around pincodes and drops phone numbers", () => {
    const text = ["Menu", "About", "x", "y", "z", "w", "v", "Bangalore", "E-City", "Tower 2, Electronic City", "Bangalore", "560100", "+91 80 6642 2222", "Footer", "More"].join("\n");
    const out = addressBlocks(text);
    expect(out).toContain("Tower 2, Electronic City");
    expect(out).toContain("560100");
    expect(out).not.toContain("6642");
    expect(out).not.toContain("Menu");
    expect(addressBlocks("Call +91 98765 43210 today")).toBe("");
  });
});
