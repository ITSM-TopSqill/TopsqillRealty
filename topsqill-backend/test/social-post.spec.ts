import { describe, it, expect, vi, afterEach } from "vitest";
import { postToFacebook, postToInstagram, setSocialPollMs, SocialPostService } from "../src/integrations/social-post.service";

setSocialPollMs(0);
const calls: { url: string; body: Record<string, string> }[] = [];
function meta(status = "FINISHED") {
  calls.length = 0;
  let n = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: URLSearchParams }) => {
    calls.push({ url, body: Object.fromEntries(init?.body ?? []) });
    return { ok: true, status: 200, json: async () => (init ? { id: `id${++n}` } : { status_code: status }) };
  }));
}
afterEach(() => vi.unstubAllGlobals());

const fb = { graph: "https://g", pageId: "P", token: "t" };
const ig = { graph: "https://i", igUserId: "U", token: "t" };
const photo = { kind: "image" as const, url: "https://m/a.jpg" };
const video = { kind: "video" as const, url: "https://m/a.mp4" };

describe("posting to a member's own accounts", () => {
  it("puts several photos in one Facebook post", async () => {
    meta();
    await postToFacebook(fb, [photo, photo], "Hello");
    expect(calls.map((c) => c.url)).toEqual(["https://g/P/photos", "https://g/P/photos", "https://g/P/feed"]);
    expect(calls[0].body.published).toBe("false");
    expect(calls[2].body["attached_media[1]"]).toBe('{"media_fbid":"id2"}');
  });

  it("refuses a video mixed with photos on Facebook before sending anything", async () => {
    meta();
    await expect(postToFacebook(fb, [video, photo], "")).rejects.toThrow("one video");
    expect(calls).toHaveLength(0);
  });

  it("sends a single Instagram video as a reel, then publishes it", async () => {
    meta();
    await postToInstagram(ig, [video], "Hi");
    expect(calls[0].body).toMatchObject({ media_type: "REELS", video_url: video.url, caption: "Hi" });
    expect(calls.at(-1)).toMatchObject({ url: "https://i/U/media_publish", body: { creation_id: "id1" } });
  });

  it("builds an Instagram carousel", async () => {
    meta();
    await postToInstagram(ig, [photo, video], "Hi");
    const made = calls.filter((c) => c.url === "https://i/U/media").map((c) => c.body);
    expect(made[2]).toMatchObject({ media_type: "CAROUSEL", children: "id1,id2" });
  });

  it("never publishes a file Instagram couldn't process", async () => {
    meta("ERROR");
    await expect(postToInstagram(ig, [photo], "")).rejects.toThrow();
    expect(calls.some((c) => c.url.endsWith("media_publish"))).toBe(false);
  });

  it("refuses someone else's photo", async () => {
    const read = { select: () => ({ from: () => ({ where: async () => [{ id: "m1", ownerId: "other", kind: "image", status: "ready", groupName: null, variants: { full_jpeg: "a.jpg" } }] }) }) };
    const svc = new SocialPostService(read as never, {} as never, {} as never, {} as never, {} as never);
    await expect(svc.start("me", { mediaIds: ["m1"], targets: ["facebook"] })).rejects.toThrow("isn't yours");
  });

  it("needs one video and a title for YouTube, and passes on what YouTube did", async () => {
    const rows = [{ id: "v", ownerId: "me", kind: "video", status: "ready", groupName: null, variants: { mp4: "https://m/a.mp4" } }, { id: "p", ownerId: "me", kind: "image", status: "ready", groupName: null, variants: { full_jpeg: "https://m/a.jpg" } }];
    const read = { select: () => ({ from: () => ({ where: async () => rows }) }) };
    const store = new Map<string, string>();
    const redis = { set: async (k: string, v: string) => (store.set(k, v), "OK"), get: async (k: string) => store.get(k) ?? null, del: async (k: string) => store.delete(k) };
    const post = vi.fn(async () => ({ url: "https://youtu.be/x", note: "private for now" }));
    const svc = new SocialPostService(read as never, { redis } as never, {} as never, {} as never, { post } as never);
    const youtube = { title: " My cakes ", privacy: "public" as const, madeForKids: false };
    await expect(svc.start("me", { mediaIds: ["v", "p"], targets: ["youtube"], youtube })).rejects.toThrow("one video");
    await expect(svc.start("me", { mediaIds: ["p"], targets: ["youtube"], youtube })).rejects.toThrow("one video");
    await expect(svc.start("me", { mediaIds: ["v"], targets: ["youtube"], youtube: { ...youtube, title: "  " } })).rejects.toThrow("title");
    expect(post).not.toHaveBeenCalled();
    const { id } = await svc.start("me", { mediaIds: ["v"], caption: "Fresh", targets: ["youtube"], youtube });
    await vi.waitFor(async () => expect((await svc.job("me", id)).done).toBe(true));
    expect(post).toHaveBeenCalledWith("me", "v", { ...youtube, title: "My cakes" }, "Fresh");
    expect((await svc.job("me", id)).results).toEqual([{ target: "youtube", ok: true, url: "https://youtu.be/x", note: "private for now" }]);
  });
});
