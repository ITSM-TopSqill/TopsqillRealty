import { describe, expect, it } from "vitest";
import { findWebsite, pagesToRead, uniquePictures } from "../src/business/website-reader";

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
