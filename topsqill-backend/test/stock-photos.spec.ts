import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/common/env", () => ({ env: { PEXELS_API_KEY: "test-key" } }));
import { searchStockPhotos, stockPhotoBytes } from "../src/business/stock-photos";

const photo = (id: number) => ({ id, url: `https://www.pexels.com/photo/${id}/`, alt: `alt ${id}`, photographer: "P", photographer_url: "https://www.pexels.com/@p",
  src: { medium: `https://images.pexels.com/${id}/m.jpg`, large: "", large2x: `https://images.pexels.com/${id}/l.jpg` } });

afterEach(() => vi.unstubAllGlobals());

describe("stock photos", () => {
  it("merges search terms without repeats and stops at the limit", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const q = new URL(url).searchParams.get("query");
      const ids = q === "bakery" ? [1, 2, 3] : [3, 4, 5];
      return new Response(JSON.stringify({ photos: ids.map(photo) }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const out = await searchStockPhotos(["bakery", "cakes"], 4);
    expect(out.map((p) => p.id)).toEqual([1, 2, 3, 4]);
    expect(((fetchMock.mock.calls[0] as unknown[])[1] as { headers: { Authorization: string } }).headers.Authorization).toBe("test-key");
  });

  it("only downloads from Pexels' image host", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...photo(9), src: { ...photo(9).src, large2x: "https://evil.example/x.jpg" } }), { status: 200 })));
    await expect(stockPhotoBytes(9)).rejects.toThrow("Unexpected photo address");
  });
});
