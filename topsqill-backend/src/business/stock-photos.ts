import { env } from "../common/env";

/**
 * Stock photos from Pexels for a business's page. Pexels photos are free to
 * use commercially; the API terms ask apps to show "Photos provided by Pexels"
 * and to credit the photographer where possible, which the form does.
 */
export type StockPhoto = { id: number; thumb: string; alt: string; photographer: string; photographerUrl: string; pageUrl: string };

const API = "https://api.pexels.com/v1";
const cache = new Map<string, { at: number; photos: StockPhoto[] }>();
const TTL = 6 * 3600_000;

export const stockPhotosConfigured = () => !!env.PEXELS_API_KEY;

type PexelsPhoto = { id: number; url: string; alt?: string; photographer: string; photographer_url: string; src: { medium: string; large: string; large2x: string } };

async function pexels<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: env.PEXELS_API_KEY! }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Pexels ${res.status}`);
  return (await res.json()) as T;
}

/** Up to `limit` photos across the search terms, without repeats. */
export async function searchStockPhotos(terms: string[], limit = 9): Promise<StockPhoto[]> {
  if (!stockPhotosConfigured()) return [];
  const out: StockPhoto[] = [];
  const seen = new Set<number>();
  const per = Math.max(3, Math.ceil(limit / Math.max(1, terms.length)) + 1);
  for (const term of terms.slice(0, 3)) {
    const key = `${term.toLowerCase()}|${per}`;
    let photos = cache.get(key)?.at && Date.now() - cache.get(key)!.at < TTL ? cache.get(key)!.photos : null;
    if (!photos) {
      try {
        const r = await pexels<{ photos: PexelsPhoto[] }>(`/search?query=${encodeURIComponent(term)}&per_page=${per}&orientation=landscape`);
        photos = r.photos.map((p) => ({ id: p.id, thumb: p.src.medium, alt: (p.alt || term).slice(0, 140), photographer: p.photographer, photographerUrl: p.photographer_url, pageUrl: p.url }));
        cache.set(key, { at: Date.now(), photos });
      } catch { photos = []; }
    }
    for (const p of photos) if (!seen.has(p.id) && out.length < limit) { seen.add(p.id); out.push(p); }
  }
  return out;
}

/** One photo's bytes at a size fit for a cover. Only Pexels' own image host is ever fetched. */
export async function stockPhotoBytes(id: number): Promise<{ body: Buffer; type: string; name: string }> {
  const p = await pexels<PexelsPhoto>(`/photos/${id}`);
  const url = new URL(p.src.large2x);
  if (url.protocol !== "https:" || url.hostname !== "images.pexels.com") throw new Error("Unexpected photo address");
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Photo ${res.status}`);
  const type = res.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  if (!type.startsWith("image/")) throw new Error("Not an image");
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > 15e6) throw new Error("Photo too large");
  return { body, type, name: `pexels-${id}.${type === "image/png" ? "png" : "jpg"}` };
}
