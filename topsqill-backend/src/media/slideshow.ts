/**
 * A short ad video made from still slides (drawn in the browser, so the words are spelt right):
 * each slide drifts in slowly and fades into the next, with a silent sound track.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const SLIDE_SIZES = { story: { w: 1080, h: 1920 }, square: { w: 1080, h: 1080 } } as const;
export type SlideFormat = keyof typeof SLIDE_SIZES;

export const SLIDE_SECONDS = 4;
const FADE_SECONDS = 0.6;
const FPS = 30;

/** How long the finished video runs: the fades overlap. */
export const videoSeconds = (slides: number) => +(slides * SLIDE_SECONDS - (slides - 1) * FADE_SECONDS).toFixed(2);

/** The ffmpeg command for these slide files. */
export function slideshowArgs(files: string[], format: SlideFormat, out: string): string[] {
  const { w, h } = SLIDE_SIZES[format];
  const frames = SLIDE_SECONDS * FPS;
  const inputs = files.flatMap((f) => ["-loop", "1", "-framerate", String(FPS), "-t", String(SLIDE_SECONDS), "-i", f]);
  // Enlarged first so the slow zoom moves smoothly instead of jumping a pixel at a time. It stays
  // small (5%) so the words near the edges are never cut off.
  const each = files.map((_, i) =>
    `[${i}:v]scale=${Math.round(w * 1.5)}:${Math.round(h * 1.5)},zoompan=z='1+0.05*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${w}x${h}:fps=${FPS},setsar=1,format=yuv420p,settb=AVTB[s${i}]`);
  const fades: string[] = [];
  let last = "s0";
  for (let i = 1; i < files.length; i++) {
    const offset = (i * (SLIDE_SECONDS - FADE_SECONDS)).toFixed(2);
    fades.push(`[${last}][s${i}]xfade=transition=fade:duration=${FADE_SECONDS}:offset=${offset}[x${i}]`);
    last = `x${i}`;
  }
  return [
    "-y", "-v", "error", ...inputs,
    "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
    "-filter_complex", [...each, ...fades].join(";"),
    "-map", `[${last}]`, "-map", `${files.length}:a`,
    "-t", String(videoSeconds(files.length)),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-threads", "2",
    "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out,
  ];
}

/** Makes the MP4 from JPEG slides. */
export async function makeSlideshow(slides: Buffer[], format: SlideFormat): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "slides-"));
  try {
    const files = await Promise.all(slides.map(async (b, i) => { const f = join(dir, `${i}.jpg`); await writeFile(f, b); return f; }));
    const out = join(dir, "ad.mp4");
    await run("ffmpeg", slideshowArgs(files, format, out), { timeout: 150_000, maxBuffer: 4 * 1024 * 1024 });
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
