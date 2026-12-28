import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeSlideshow, slideshowArgs, videoSeconds } from "../src/media/slideshow";

const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"]); return true; } catch { return false; } })();

describe("ad video from slides", () => {
  it("overlaps the fades and keeps the sound input after the pictures", () => {
    expect(videoSeconds(3)).toBe(10.8);
    const args = slideshowArgs(["a.jpg", "b.jpg", "c.jpg"], "story", "out.mp4");
    const graph = args[args.indexOf("-filter_complex") + 1];
    expect(graph).toContain("offset=3.40[x1]");
    expect(graph).toContain("offset=6.80[x2]");
    expect(args[args.lastIndexOf("-map") + 1]).toBe("3:a");
  });

  it.skipIf(!hasFfmpeg)("makes a playable MP4 of the right size and length", async () => {
    const dir = mkdtempSync(join(tmpdir(), "slides-test-"));
    const slides = ["red", "blue"].map((c) => {
      const f = join(dir, `${c}.jpg`);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=${c}:s=1080x1080`, "-frames:v", "1", f]);
      return readFileSync(f);
    });
    const out = join(dir, "out.mp4");
    writeFileSync(out, await makeSlideshow(slides, "square"));
    const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-of", "json", "-show_streams", "-show_format", out]).toString());
    expect(info.streams.map((s: { codec_type: string }) => s.codec_type).sort()).toEqual(["audio", "video"]);
    expect(info.streams.find((s: { codec_type: string }) => s.codec_type === "video")).toMatchObject({ width: 1080, height: 1080, codec_name: "h264" });
    expect(Number(info.format.duration)).toBeCloseTo(7.4, 0);
  }, 90_000);
});
