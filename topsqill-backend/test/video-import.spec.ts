import { describe, it, expect, vi, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withVideo, videoDuration, audioTrack, videoFrames, transcribe } from "../src/business/video-import";

vi.mock("../src/common/env", () => ({ env: { CLOUDFLARE_ACCOUNT_ID: "acct123", CLOUDFLARE_AI_TOKEN: "test-token" } }));

const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();

function makeVideo(withSound: boolean): Buffer {
  const dir = mkdtempSync(join(tmpdir(), "tq-test-"));
  const out = join(dir, "t.mp4");
  const args = ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=duration=8:size=320x240:rate=10"];
  if (withSound) args.push("-f", "lavfi", "-i", "sine=frequency=440:duration=8");
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p");
  if (withSound) args.push("-c:a", "aac", "-shortest");
  args.push(out);
  execFileSync("ffmpeg", args, { stdio: "ignore" });
  return readFileSync(out);
}

describe.skipIf(!hasFfmpeg)("video import: ffmpeg steps", () => {
  it("reads the length, pulls audio and four frames from a video with sound", async () => {
    const bytes = makeVideo(true);
    await withVideo(bytes, async (w) => {
      const seconds = await videoDuration(w.input);
      expect(seconds).toBeGreaterThan(7);
      expect(seconds).toBeLessThan(9);
      const audio = await audioTrack(w.input, w.dir);
      expect(audio && audio.length).toBeGreaterThan(1000);
      const frames = await videoFrames(w.input, w.dir, seconds, 4);
      expect(frames).toHaveLength(4);
      expect(frames.every((f) => f[0] === 0xff && f[1] === 0xd8)).toBe(true); // JPEG start marker
    });
  });

  it("reports no audio for a silent video", async () => {
    await withVideo(makeVideo(false), async (w) => {
      expect(await audioTrack(w.input, w.dir)).toBeNull();
    });
  });

  it("refuses bytes that are not a video", async () => {
    await expect(withVideo(Buffer.from("not a video at all"), (w) => videoDuration(w.input))).rejects.toBeTruthy();
  });
});

describe("video import: speech step", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends the audio to Whisper and returns the transcript text", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ success: true, result: { text: " Air Max trainer, two thousand rupees " } }), { status: 200 }));
    const text = await transcribe(Buffer.from("mp3-bytes"));
    expect(text).toBe("Air Max trainer, two thousand rupees");
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/ai\/run\/@cf\/openai\/whisper$/);
    expect((init.headers as Record<string, string>)["content-type"]).toBe("audio/mpeg");
    expect(Buffer.from(init.body as Buffer).toString()).toBe("mp3-bytes");
  });

  it("throws when the speech service refuses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
    await expect(transcribe(Buffer.from("x"))).rejects.toThrow(/speech 500/);
  });
});
