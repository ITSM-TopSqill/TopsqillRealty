import { describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { withVideo, videoDuration, videoFrames, audioTrack } from "../src/business/video-import";

// A phone-style clip: H.265 (HEVC) in a .mov, portrait. Built once with ffmpeg; skipped if the fixture is missing.
const FIXTURE = join(__dirname, "fixtures", "phone-portrait.mov");

describe("phone video (HEVC, portrait)", () => {
  it.skipIf(!existsSync(FIXTURE))("reads duration, sound and upright frames", async () => {
    const bytes = readFileSync(FIXTURE);
    await withVideo(bytes, async (w) => {
      expect(await videoDuration(w.input)).toBeGreaterThan(3);
      expect(await audioTrack(w.input, w.dir)).not.toBeNull();
      const frames = await videoFrames(w.input, w.dir, await videoDuration(w.input), 4);
      expect(frames.length).toBe(4);
      const framePath = join(tmpdir(), `tq-phone-frame-${process.pid}.jpg`);
      writeFileSync(framePath, frames[0]);
      const size = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", framePath]).toString().trim().split(",").map(Number);
      expect(size[1]).toBeGreaterThan(size[0]); // taller than wide: upright, not sideways
    });
  });
});
