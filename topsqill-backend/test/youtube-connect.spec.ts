import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../src/common/env", () => ({ env: { WEB_URL: "https://www.example.test/", YOUTUBE_CLIENT_ID: "cid", YOUTUBE_CLIENT_SECRET: "sec", JWT_SECRET: "j" }, isProd: () => false }));
import { YouTubeService } from "../src/integrations/youtube.service";

const BOTH = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
function setup(o: { scope?: string; channel?: unknown[]; row?: unknown } = {}) {
  const store = new Map<string, string>();
  const redis = { set: async (k: string, v: string) => (store.set(k, v), "OK"), get: async (k: string) => store.get(k) ?? null, del: async (k: string) => store.delete(k) };
  const saved: Record<string, unknown>[] = [], removed: string[] = [], urls: string[] = [];
  let deleted = 0;
  const db = {
    insert: () => ({ values: (v: Record<string, unknown>) => { saved.push(v); return { onConflictDoUpdate: async () => {} }; } }),
    delete: () => ({ where: async () => { deleted++; } }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (o.row ? [o.row] : []) }) }) }),
  };
  const secrets = { put: vi.fn(async (n: string) => n), get: async () => "refresh-1", remove: async (n: string) => { removed.push(n); } };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    urls.push(url);
    const body = url.includes("/token") ? { access_token: "a", refresh_token: `r-${Math.random()}`, scope: o.scope ?? BOTH } : { items: o.channel ?? [{ id: "UC1", snippet: { title: "Asha Cakes" } }] };
    return { ok: true, status: 200, json: async () => body };
  }));
  const svc = new YouTubeService(db as never, db as never, secrets as never, { redis } as never);
  return { svc, saved, removed, urls, secrets, deletes: () => deleted };
}
afterEach(() => vi.unstubAllGlobals());

describe("connecting a member's own YouTube channel", () => {
  it("sends them to Google and saves their channel, with the key kept apart", async () => {
    const t = setup();
    const url = new URL((await t.svc.authorizeUrl("u1")).url);
    expect(url.searchParams.get("redirect_uri")).toBe("https://www.example.test/api/youtube/callback");
    expect(url.searchParams.get("scope")).toBe(BOTH);
    expect(await t.svc.connect("u1", "code", url.searchParams.get("state")!)).toEqual({ connected: true, channelName: "Asha Cakes" });
    expect(t.saved[0]).toMatchObject({ ownerId: "u1", channelId: "UC1", secretRef: "yt-u1", canPost: true });
    expect(JSON.stringify(t.saved)).not.toContain("r-0.");
  });

  it("refuses another member's sign-in, and a used one", async () => {
    const t = setup();
    const state = new URL((await t.svc.authorizeUrl("u1")).url).searchParams.get("state")!;
    await expect(t.svc.connect("u2", "code", state)).rejects.toThrow("expired");
    await t.svc.connect("u1", "code", state);
    await expect(t.svc.connect("u1", "code", state)).rejects.toThrow("expired");
  });

  it("keeps nothing when a permission is unticked or there is no channel", async () => {
    for (const o of [{ scope: BOTH.split(" ")[0] }, { channel: [] }]) {
      const t = setup(o);
      const state = new URL((await t.svc.authorizeUrl("u1")).url).searchParams.get("state")!;
      await expect(t.svc.connect("u1", "code", state)).rejects.toThrow();
      expect(t.saved).toHaveLength(0);
      expect(t.secrets.put).not.toHaveBeenCalled();
      expect(t.urls.at(-1)).toContain("/revoke");
    }
  });

  it("takes access away at Google when they disconnect", async () => {
    const t = setup({ row: { secretRef: "yt-u1" } });
    await t.svc.disconnect("u1");
    expect(t.urls).toEqual(["https://oauth2.googleapis.com/revoke"]);
    expect(t.removed).toEqual(["yt-u1"]);
    expect(t.deletes()).toBe(1);
  });
});
