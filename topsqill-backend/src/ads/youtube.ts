import { videoEmbed } from "../common/embeds";

/** The 11-character YouTube video id in a YouTube link (watch, youtu.be, Shorts, embed), or null. */
export function youtubeIdFrom(raw?: string | null): string | null {
  const e = videoEmbed(raw?.trim());
  return e?.provider === "youtube" ? new URL(e.url).searchParams.get("v") : null;
}

/** The video's own thumbnail on YouTube. */
export const youtubeThumb = (id: string) => `https://img.youtube.com/vi/${id}/hqdefault.jpg`;

/**
 * The square logo Google requires on every YouTube (Demand Gen) ad: 1:1, at least 144px, JPEG, under
 * 150 KB. Cut from the centre of the first photo, or the video's thumbnail when there's no photo.
 */
export async function squareLogo(sources: string[]): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  for (const src of sources.filter(Boolean)) {
    try {
      const res = await fetch(src, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      const input = Buffer.from(await res.arrayBuffer());
      for (const [size, quality] of [[600, 80], [400, 70], [240, 60]] as const) {
        const out = await sharp(input).rotate().resize(size, size, { fit: "cover", position: "centre" }).jpeg({ quality, mozjpeg: true }).toBuffer();
        if (out.length < 150_000) return out;
      }
    } catch { /* try the next picture */ }
  }
  throw new Error("Couldn't make the square logo YouTube ads need: add a photo, or check the YouTube link.");
}
