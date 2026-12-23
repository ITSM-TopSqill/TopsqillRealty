import { describe, expect, it } from "vitest";
import { randomBytes } from "crypto";
import { assembleUpload, CHUNK_BYTES, putChunk, startUpload } from "../src/business/video-upload";

const BIZ = "biz-1";
const USER = "user-1";

describe("chunked video upload", () => {
  it("joins the pieces back into the same video", async () => {
    const video = randomBytes(CHUNK_BYTES * 2 + 1000);
    const { uploadId, chunks } = await startUpload(USER, BIZ, video.length);
    expect(chunks).toBe(3);
    for (let i = 0; i < chunks; i++) {
      const piece = video.subarray(i * CHUNK_BYTES, Math.min((i + 1) * CHUNK_BYTES, video.length));
      await putChunk(USER, BIZ, uploadId, i, piece);
    }
    const joined = await assembleUpload(USER, BIZ, uploadId);
    expect(joined.equals(video)).toBe(true);
  });

  it("refuses another member's upload", async () => {
    const { uploadId } = await startUpload(USER, BIZ, 100);
    await expect(putChunk("someone-else", BIZ, uploadId, 0, Buffer.alloc(100))).rejects.toThrow();
    await expect(assembleUpload(USER, "other-biz", uploadId)).rejects.toThrow();
  });

  it("refuses a piece of the wrong size", async () => {
    const { uploadId } = await startUpload(USER, BIZ, CHUNK_BYTES + 10);
    await expect(putChunk(USER, BIZ, uploadId, 0, Buffer.alloc(10))).rejects.toThrow(/wrong size/);
  });

  it("refuses a piece number outside the video", async () => {
    const { uploadId } = await startUpload(USER, BIZ, 100);
    await expect(putChunk(USER, BIZ, uploadId, 5, Buffer.alloc(100))).rejects.toThrow(/does not belong/);
  });

  it("refuses a video over 10 MB and an empty one", async () => {
    await expect(startUpload(USER, BIZ, 11 * 1024 * 1024)).rejects.toThrow(/larger than 10 MB/);
    await expect(startUpload(USER, BIZ, 0)).rejects.toThrow(/empty/);
  });

  it("says so when a piece is missing", async () => {
    const { uploadId } = await startUpload(USER, BIZ, 100);
    await expect(assembleUpload(USER, BIZ, uploadId)).rejects.toThrow(/missing/);
  });

  it("rejects a malformed upload id", async () => {
    await expect(putChunk(USER, BIZ, "../../etc", 0, Buffer.alloc(1))).rejects.toThrow();
  });
});
