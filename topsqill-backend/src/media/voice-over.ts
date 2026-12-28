/**
 * A spoken line for an ad video, made by Cloudflare's speech model (English only) with the same
 * account and token as the AI pictures.
 */
import { env } from "../common/env";
import { speakable } from "../common/tts";

export const VOICE_MODEL = "@cf/deepgram/aura-1";
const SPEAKERS = { female: "asteria", male: "orion" } as const;
export type Speaker = keyof typeof SPEAKERS;

/** How a person would read an ad: a phone number digit by digit (in two halves), money in words. */
export function spokenScript(text: string) {
  return speakable(text.replace(/(?<!\d)(?:\+91[\s-]?|0)?([6-9]\d{4})[\s-]?(\d{5})(?!\d)/g,
    (_m, a: string, b: string) => `${[...a].join(" ")}, ${[...b].join(" ")}`));
}

/** MP3 bytes, or null when speech isn't set up or the service didn't answer. */
export async function voiceOver(script: string, speaker: Speaker): Promise<Buffer | null> {
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_AI_TOKEN) return null;
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/ai/run/${VOICE_MODEL}`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.CLOUDFLARE_AI_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ text: spokenScript(script), speaker: SPEAKERS[speaker] }),
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("audio/")) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch { return null; }
}
