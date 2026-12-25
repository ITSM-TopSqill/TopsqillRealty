import { env } from "../common/env";

/**
 * AI-made images for business pages, from Cloudflare Workers AI
 * (FLUX.1 [schnell]). Images come back as base64 JPEGs and are never stored
 * here: the member's browser adds the ones they pick like any upload.
 */
export const AI_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
/** Image-to-image: FLUX.2 [klein] 9B (tested best for retouching: bright, neutral, sharp, faithful) edits a member's photo from an instruction. */
export const AI_EDIT_MODEL = "@cf/black-forest-labs/flux-2-klein-9b";
export const ENHANCE_PROMPT = "Professional photo retouch of this exact photo: correct the exposure so it is bright and well lit, fix the white balance to clean neutral daylight colours, increase clarity and sharpness, reduce noise and grain, richer but natural colours, crisp detail, tidy the composition. Keep the same subject, layout and products exactly; do not add or remove objects, text or logos. High-end commercial photography quality.";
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
  return readImage(res);
}

async function readImage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { success?: boolean; result?: { image?: string }; errors?: { code?: number; message?: string }[] } | null;
  if (!res.ok || !body?.result?.image) {
    const msg = body?.errors?.[0]?.message ?? `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new AiImageError(`Cloudflare refused the token (${msg}).`);
    if (res.status === 429 || /allocation|limit|neurons/i.test(msg)) throw new AiImageError("Today's free image allowance is used up. Try again tomorrow.");
    throw new AiImageError(`Cloudflare couldn't make the image (${msg}).`);
  }
  return body.result.image;
}

/**
 * Edits one photo (image-to-image). The photo arrives already resized by the
 * browser (at most 1024 px); width and height keep its shape.
 */
export async function editImage(prompt: string, photo: Buffer, mimeType: string, width: number, height: number): Promise<string> {
  const form = new FormData();
  form.append("prompt", prompt.slice(0, 2000));
  form.append("input_image_0", new Blob([new Uint8Array(photo)], { type: mimeType }), mimeType === "image/png" ? "photo.png" : "photo.jpg");
  form.append("steps", "4");
  form.append("width", String(width));
  form.append("height", String(height));
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID!)}/ai/run/${AI_EDIT_MODEL}`;
  const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${env.CLOUDFLARE_AI_TOKEN}` }, body: form, signal: AbortSignal.timeout(90_000) });
  return readImage(res);
}

/** Size to ask for: the photo's shape, at most 1024 px, in steps of 16 (the model's grid). */
export function editSize(w: number, h: number) {
  const scale = Math.min(1, 1024 / Math.max(w, h, 1));
  const snap = (v: number) => Math.max(256, Math.round((v * scale) / 16) * 16);
  return { width: snap(w), height: snap(h) };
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

/**
 * Image models misspell every word and invent digits, so a picture is never
 * asked for writing. Phone numbers, addresses of sites and quoted wording are
 * taken out of what the model is told; the app types them on top instead.
 */
const PHONE = /\+?\d(?:[\s().-]{0,2}\d){7,14}/g;
export const NO_WRITING = "Clean photograph only: no text, no letters, no numbers, no signs, no logos, no watermarks.";
export const findPhone = (text: string) => text.match(PHONE)?.[0]?.trim() ?? "";
export const withoutPhone = (text: string) => text.replace(PHONE, "").replace(/\s{2,}/g, " ").trim();
export const sceneOnly = (text: string) => text
  .replace(PHONE, " ").replace(/\S+@\S+|https?:\/\/\S+|www\.\S+/gi, " ").replace(/["“][^"”]*["”]/g, " ")
  .replace(/[^.!?\n,]*\b(contact|call|whatsapp|phone|number|reach us)\b[^.!?\n]*/gi, " ")
  .replace(/\s+([.,!?])/g, "$1").replace(/[\s,]+$/g, "").replace(/\s{2,}/g, " ").trim();
export const pictureOnly = (prompt: string) => `${sceneOnly(prompt.replace(NO_WRITING, "")).replace(/[.\s]+$/, "")}. ${NO_WRITING}`;

/** Rule-written prompts, when AI can't write them. */
export function rulePrompts(subject: string, n: number): string[] {
  const s = subject.trim() || "a small local business";
  const styles = [
    `Professional, photorealistic photo of ${s}, products neatly displayed, warm natural light, shallow depth of field`,
    `Bright, inviting interior of ${s} in India, clean and modern, wide angle, natural daylight, photorealistic`,
    `Happy customers being served at ${s} in India, candid, photorealistic, soft light`,
  ];
  return styles.slice(0, n).map((p) => `${p}. ${NO_WRITING}`);
}
