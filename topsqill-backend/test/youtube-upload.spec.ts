import { describe, it, expect, vi, afterEach } from "vitest";
import { youtubeUpload, videoStateOf } from "../src/ads/youtube-upload";

const oauth = { client_id: "a", client_secret: "b", refresh_token: "r-yt-test-123456" };
afterEach(() => vi.unstubAllGlobals());

describe("YouTube upload", () => {
  it("starts a resumable unlisted upload, then sends the bytes", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("oauth2.googleapis.com")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
      if (url.includes("uploadType=resumable")) return new Response("", { status: 200, headers: { location: "https://upload.example/session" } });
      return new Response(JSON.stringify({ id: "abcDEF12345" }));
    }));
    const id = await youtubeUpload(oauth, { body: Buffer.from("video"), mimeType: "video/mp4", title: "Fresh cakes <b>Bandra</b>" });
    expect(id).toBe("abcDEF12345");
    const start = calls.find((c) => c.url.includes("uploadType=resumable"))!;
    const meta = JSON.parse(String(start.init.body));
    expect(meta.status).toEqual({ privacyStatus: "unlisted", selfDeclaredMadeForKids: false, embeddable: true });
    expect(meta.snippet.title).toBe("Fresh cakes bBandra/b");
    expect((start.init.headers as Record<string, string>)["x-upload-content-length"]).toBe("5");
    const put = calls.find((c) => c.url === "https://upload.example/session")!;
    expect(put.init.method).toBe("PUT");
  });

  it("explains a missing upload scope", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("oauth2.googleapis.com")) return new Response(JSON.stringify({ access_token: "t2", expires_in: 3600 }));
      return new Response(JSON.stringify({ error: { message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } }), { status: 403 });
    }));
    await expect(youtubeUpload({ ...oauth, refresh_token: "r-other-98765432" }, { body: Buffer.from("v"), mimeType: "video/mp4", title: "x" }))
      .rejects.toThrow(/youtube.upload scope/);
  });
});

describe("YouTube video state", () => {
  it("only a processed, non-private video can run", () => {
    expect(videoStateOf({ uploadStatus: "processed", privacyStatus: "unlisted" }).ready).toBe(true);
    expect(videoStateOf({ uploadStatus: "uploaded", privacyStatus: "unlisted" }).problem).toMatch(/still processing/);
    expect(videoStateOf({ uploadStatus: "processed", privacyStatus: "private" }).problem).toMatch(/audits/);
    expect(videoStateOf({ uploadStatus: "rejected", rejectionReason: "copyright" }).problem).toMatch(/copyright/);
  });
});
