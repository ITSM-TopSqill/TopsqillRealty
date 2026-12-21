import { env } from "../common/env";

/**
 * AI-made images for business pages, from Cloudflare Workers AI
 * (FLUX.1 [schnell]). Images come back as base64 JPEGs and are never stored
 * here: the member's browser adds the ones they pick like any upload.
 */
export const AI_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
/** Images one member may make a day, so the free allowance can't be used up by one account. */
export const AI_IMAGES_PER_DAY = 12;

export const aiImagesConfigured = () => !!(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_AI_TOKEN);

export class AiImageError extends Error {}

/** One image for one prompt. */
export async function generateImage(prompt: string): Promise<string> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID!)}/ai/run/${AI_IMAGE_MODEL}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CLOUDFLARE_AI_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 }),
    signal: AbortSignal.timeout(60_000),
  });
  const body = (await res.json().catch(() => null)) as { success?: boolean; result?: { image?: string }; errors?: { code?: number; message?: string }[] } | null;
  if (!res.ok || !body?.result?.image) {
    const msg = body?.errors?.[0]?.message ?? `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new AiImageError(`Cloudflare refused the token (${msg}).`);
    if (res.status === 429 || /allocation|limit|neurons/i.test(msg)) throw new AiImageError("Today's free image allowance is used up. Try again tomorrow.");
    throw new AiImageError(`Cloudflare couldn't make the image (${msg}).`);
  }
  return body.result.image;
}

/** Per-member daily count, in memory (it resets if the server restarts). */
const used = new Map<string, { day: string; n: number }>();
const today = () => new Date().toISOString().slice(0, 10);

export function imagesLeft(userId: string) {
  const u = used.get(userId);
  return AI_IMAGES_PER_DAY - (u && u.day === today() ? u.n : 0);
}
export function countImages(userId: string, n: number) {
  const d = today();
  const u = used.get(userId);
  used.set(userId, { day: d, n: (u && u.day === d ? u.n : 0) + n });
}

/** Rule-written prompts, when AI can't write them. */
export function rulePrompts(subject: string, n: number): string[] {
  const s = subject.trim() || "a small local business";
  const styles = [
    `Professional, photorealistic photo of ${s}, products neatly displayed, warm natural light, shallow depth of field`,
    `Bright, inviting interior of ${s} in India, clean and modern, wide angle, natural daylight, photorealistic`,
    `Happy customers being served at ${s} in India, candid, photorealistic, soft light`,
  ];
  return styles.slice(0, n).map((p) => `${p}. No text, no logos, no watermarks.`);
}
