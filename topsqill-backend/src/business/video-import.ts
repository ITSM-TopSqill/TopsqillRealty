import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env } from "../common/env";

const run = promisify(execFile);
const OPTS = { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 };

/** Runs a video through a temporary folder, deleted afterwards whatever happens. */
export async function withVideo<T>(bytes: Buffer, fn: (w: { dir: string; input: string }) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "tq-video-"));
  try {
    const input = join(dir, "input.bin");
    await writeFile(input, bytes);
    return await fn({ dir, input });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Seconds in the video. Throws when the file is not a readable video. */
export async function videoDuration(input: string): Promise<number> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", input], OPTS);
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("no duration");
  return seconds;
}

/** The spoken words as a small mono MP3, or null when the video has no sound. */
export async function audioTrack(input: string, dir: string): Promise<Buffer | null> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", input], OPTS);
  if (!stdout.trim()) return null;
  const out = join(dir, "audio.mp3");
  await run("ffmpeg", ["-y", "-v", "error", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", out], OPTS);
  return readFile(out);
}

/** Still frames spread evenly across the video (not the very first or last second), as JPEGs. */
export async function videoFrames(input: string, dir: string, seconds: number, count = 4): Promise<Buffer[]> {
  const frames: Buffer[] = [];
  for (let i = 0; i < count; i++) {
    const at = (seconds * (i + 1)) / (count + 1);
    const out = join(dir, `frame-${i}.jpg`);
    await run("ffmpeg", ["-y", "-v", "error", "-ss", at.toFixed(2), "-i", input, "-frames:v", "1", "-vf", "scale=768:-2", "-q:v", "5", out], OPTS);
    frames.push(await readFile(out));
  }
  return frames;
}

/** Speech to text with Cloudflare's Whisper model, on the same account as the AI images. */
export async function transcribe(mp3: Buffer): Promise<string> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID!)}/ai/run/@cf/openai/whisper`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CLOUDFLARE_AI_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ audio: mp3.toString("base64") }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`speech ${res.status}`);
  const body = (await res.json()) as { result?: { text?: string } };
  return (body.result?.text ?? "").trim();
}

export const speechConfigured = () => !!(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_AI_TOKEN);
