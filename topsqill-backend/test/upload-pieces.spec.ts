import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Uploads go through the website's domain, which refuses bodies over ~4.5 MB, so big files arrive in pieces.
describe("uploads in pieces", () => {
  let storage: typeof import("../src/media/storage");
  beforeAll(async () => {
    process.env.DATABASE_URL = "postgres://x@localhost/x";
    process.env.JWT_SECRET = "test-secret-at-least-16";
    delete process.env.GCP_PROJECT_ID;
    process.env.LOCAL_MEDIA_DIR = mkdtempSync(join(tmpdir(), "tsq-pieces-"));
    storage = await import("../src/media/storage");
  });

  it("puts the pieces back together in order", async () => {
    const a = Buffer.alloc(5, 1), b = Buffer.alloc(3, 2);
    expect(await storage.saveLocalUploadPart("uploads/u/v.mp4", 0, a)).toBe(5);
    expect(await storage.saveLocalUploadPart("uploads/u/v.mp4", 5, b)).toBe(8);
    expect(await storage.localUploadSize("uploads/u/v.mp4")).toBe(8);
    expect([...readFileSync(join(process.env.LOCAL_MEDIA_DIR!, "uploads", "uploads/u/v.mp4"))]).toEqual([1, 1, 1, 1, 1, 2, 2, 2]);
  });

  it("refuses a piece that skips ahead, and offset 0 starts afresh", async () => {
    await storage.saveLocalUploadPart("uploads/u/w.mp4", 0, Buffer.alloc(4));
    await expect(storage.saveLocalUploadPart("uploads/u/w.mp4", 10, Buffer.alloc(4))).rejects.toThrow();
    await storage.saveLocalUploadPart("uploads/u/w.mp4", 0, Buffer.alloc(2));
    expect(await storage.localUploadSize("uploads/u/w.mp4")).toBe(2);
  });
});
