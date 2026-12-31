import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/ads/secrets", () => ({ adsSecret: async (n: string) => (n === "meta-ads-token" ? "tok" : null) }));
vi.mock("../src/ads/settings", async (orig) => {
  const real = await orig<typeof import("../src/ads/settings")>();
  return { ...real, loadAds: async () => real.normaliseAds({ meta: { adAccountId: "111", pageId: "222", apiVersion: "v25.0" } as never }) };
});

import { hashContact, metaLaunch, setMetaRetryDelays } from "../src/ads/meta";
import { AudiencesService } from "../src/ads/audiences.service";

type Call = { url: string; method: string; body: any };
let calls: Call[] = [];
let n = 0;
beforeEach(() => {
  calls = []; n = 0; setMetaRetryDelays([0, 0]);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    if (u.includes("fields=access_token")) return new Response(JSON.stringify({ access_token: "pt" }));
    if (u.includes("usersreplace")) return new Response(JSON.stringify({ num_received: 2 }));
    return new Response(JSON.stringify({ id: `id${++n}` }));
  });
});

/** A fake pg pool answering by SQL text. */
function fakePool(handler: (text: string, params: unknown[]) => unknown[]) {
  const sqls: { text: string; params: unknown[] }[] = [];
  const pool = { query: async (text: string, params: unknown[] = []) => { sqls.push({ text, params }); return { rows: handler(text, params) }; } };
  return { pool: pool as never, sqls };
}

describe("hashContact", () => {
  it("matches Meta's published examples", () => {
    expect(hashContact({ email: "  Mary@Example.com " })![0]).toBe("f1904cf1a9d73a55fa5de0ac823c4403ded71afd4c3248d00bdcd0866552bb79");
    expect(hashContact({ phone: "+1 (555) 987-6543" })![1]).toBe("1ef970831d7963307784fa8688e8fce101a15685d62aa765fed23f3a2c576a4e");
  });
  it("adds India's code to a 10-digit number and skips junk", () => {
    expect(hashContact({ phone: "98765 43210" })).toEqual(hashContact({ phone: "+919876543210" }));
    expect(hashContact({ phone: "123", email: "not-an-email" })).toBeNull();
  });
});

describe("AudiencesService", () => {
  const leads = [{ phone: "+919876543210", email: "a@x.com" }, { phone: "+919876543210", email: "a@x.com" }, { phone: null, email: "b@y.in" }];

  it("needs the member's consent", async () => {
    const { pool } = fakePool(() => []);
    await expect(new AudiencesService({ writePool: pool }).create("u1", { name: "Buyers", source: {}, consent: false })).rejects.toThrow(/agreed to hear from you/);
  });

  it("uploads only hashes of the member's own leads, de-duplicated", async () => {
    const { pool, sqls } = fakePool((t) => (t.startsWith("select phone, email from leads") ? leads : t.startsWith("select name, is_admin") ? [{ name: "T", is_admin: true }] : []));
    const r = await new AudiencesService({ writePool: pool }).create("u1", { name: "Past buyers", source: { stages: ["booked", "bogus"] }, consent: true });
    expect(r.people).toBe(2);
    const leadQuery = sqls.find((s) => s.text.startsWith("select phone, email from leads"))!;
    expect(leadQuery.text).toContain("owner_id = $1");
    expect(leadQuery.params).toEqual(["u1", ["booked"]]);
    const created = calls.find((c) => c.url.includes("act_111/customaudiences"))!;
    expect(created.body).toMatchObject({ subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY" });
    const upload = calls.find((c) => c.url.includes("usersreplace"))!;
    expect(upload.body.payload.schema).toEqual(["EMAIL", "PHONE"]);
    expect(upload.body.payload.data).toHaveLength(2);
    expect(upload.body.session).toMatchObject({ batch_seq: 1, last_batch_flag: true });
    const everything = JSON.stringify(calls.map((c) => c.body));
    expect(everything).not.toContain("9876543210");
    expect(everything).not.toContain("a@x.com");
  });

  it("refuses a lookalike from a list under 100 people", async () => {
    const { pool } = fakePool((t) => (t.startsWith("select * from ad_audiences") ? [{ id: "a1", kind: "customer_list", meta_audience_id: "m1", people: 40, name: "Few" }] : []));
    await expect(new AudiencesService({ writePool: pool }).lookalike("u1", "a1", 1)).rejects.toThrow(/at least 100/);
  });

  it("makes a lookalike with the country on API versions before v27", async () => {
    const { pool } = fakePool((t) => (t.startsWith("select * from ad_audiences") ? [{ id: "a1", kind: "customer_list", meta_audience_id: "m1", people: 500, name: "Buyers", business_id: null }] : []));
    await new AudiencesService({ writePool: pool }).lookalike("u1", "a1", 3);
    const c = calls.find((x) => x.url.includes("act_111/customaudiences"))!;
    expect(c.body).toMatchObject({ subtype: "LOOKALIKE", origin_audience_id: "m1", lookalike_spec: { ratio: 0.03, country: "IN" } });
  });

  it("a campaign only gets its owner's audiences, and no lookalikes under housing", async () => {
    const rows = [
      { id: "list1", kind: "customer_list", meta_audience_id: "m1", status: "ready" },
      { id: "look1", kind: "lookalike", meta_audience_id: "m2", status: "processing" },
    ];
    const q = (async (text: string, params: unknown[]) => { expect(params[0]).toBe("owner1"); return rows; }) as never;
    expect(await AudiencesService.forCampaign(q, "owner1", { include: ["look1", "someoneElses"], exclude: ["list1"] }, false)).toEqual({ include: ["m2"], exclude: ["m1"] });
    expect(await AudiencesService.forCampaign(q, "owner1", { include: ["look1"], exclude: ["list1"] }, true)).toEqual({ include: [], exclude: ["m1"] });
  });
});

describe("audiences in the ad set", () => {
  it("includes and excludes them, with audience expansion off when showing only to them", async () => {
    const ad = { name: "Cake", link: "https://x", privacyUrl: "https://x/p", headline: "h", primaryText: "p", description: "d", pictures: ["https://cdn/x.jpg"], video: null,
      place: { lat: 1, lng: 2, city: "Noida", radiusKm: 10 }, dailyBudgetPaise: 200000, endsAt: new Date(Date.now() + 864e6), purpose: "sale" as const, property: false,
      audienceIds: { include: ["m1"], exclude: ["m9"] } };
    await metaLaunch({ token: "t", version: "v25.0", adAccountId: "111", pageId: "222", housing: false }, ad);
    const t = calls.find((c) => c.url.endsWith("act_111/adsets"))!.body.targeting;
    expect(t.custom_audiences).toEqual([{ id: "m1" }]);
    expect(t.excluded_custom_audiences).toEqual([{ id: "m9" }]);
    expect(t.targeting_automation).toEqual({ advantage_audience: 0 });
  });
});
