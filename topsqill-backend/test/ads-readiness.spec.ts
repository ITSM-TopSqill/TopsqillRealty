import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/ads/secrets", () => ({ adsSecret: async (n: string) => (n === "meta-ads-token" ? "tok" : n === "razorpay-key-secret" ? "rs" : null), secretLabel: (n: string) => `ADS_${n.toUpperCase().replace(/-/g, "_")}` }));

const fakeEnv: Record<string, string | undefined> = { META_APP_SECRET: "app-secret", WEB_URL: "https://site.example" };
vi.mock("../src/common/env", () => ({ env: new Proxy({}, { get: (_t, k: string) => fakeEnv[k] }), isProd: () => true }));

import { setMetaRetryDelays } from "../src/ads/meta";
import { metaReadiness, paymentsReadiness, siteReadiness, overall, META_PERMISSIONS, recordWebhookDelivery } from "../src/ads/readiness";
import { recordHealth } from "../src/ads/runner";
import { normaliseAds } from "../src/ads/settings";

type Reply = { status?: number; body: unknown };
let routes: [RegExp, Reply][] = [];
let posted: string[] = [];
beforeEach(() => {
  routes = []; posted = []; setMetaRetryDelays([0, 0]);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if ((init?.method ?? "GET") === "POST") posted.push(u);
    const hit = routes.find(([re]) => re.test(u));
    const r = hit?.[1] ?? { body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
});

const ctx = { token: "tok", version: "v25.0", adAccountId: "111", pageId: "222", housing: false };
const s = normaliseAds({ enabled: true, meta: { adAccountId: "111", pageId: "222", webhookVerifyToken: "w" } as never, razorpay: { keyId: "rzp_live_x" } });
const state = (items: { key: string; state: string }[], k: string) => items.find((i) => i.key === k)?.state;

function healthyMeta() {
  routes.push(
    [/\/me\/permissions/, { body: { data: META_PERMISSIONS.map((p) => ({ permission: p, status: "granted" })) } }],
    [/\/me\?/, { body: { id: "1", name: "Topsqill ads" } }],
    [/act_111\?/, { body: { name: "Topsqill", account_status: 1, currency: "INR", timezone_name: "Asia/Kolkata", tos_accepted: { custom_audience_tos: 1 } } }],
    [/222\/subscribed_apps/, { body: { data: [{ id: "app", subscribed_fields: ["leadgen"] }] } }],
    [/222\?fields=access_token/, { body: { access_token: "pt" } }],
    [/222\?fields=name%2Cleadgen_tos_accepted/, { body: { name: "Topsqill", leadgen_tos_accepted: true } }],
  );
}

describe("Meta go-live checklist", () => {
  it("passes everything on a healthy setup", async () => {
    healthyMeta();
    const items = await metaReadiness(ctx, s, "2026-12-01T10:00:00Z");
    for (const k of ["meta.appSecret", "meta.token", "meta.permissions", "meta.account", "meta.audienceTerms", "meta.page", "meta.leadTerms", "meta.pageLeads", "meta.webhook"]) expect(state(items, k), k).toBe("ok");
    expect(state(items, "meta.crm")).toBe("off");
  });

  it("stops at a dead token with the fix", async () => {
    routes.push([/\/me\?/, { status: 400, body: { error: { message: "Session has expired", code: 190, error_subcode: 463 } } }]);
    const items = await metaReadiness(ctx, s);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "meta.token", state: "fail" });
    expect(items[0].detail).toMatch(/expired or was revoked/);
  });

  it("flags missing permissions, a non-rupee account, unaccepted terms and an unsubscribed Page", async () => {
    healthyMeta();
    routes.unshift(
      [/\/me\/permissions/, { body: { data: [{ permission: "ads_management", status: "granted" }, { permission: "leads_retrieval", status: "declined" }] } }],
      [/act_111\?/, { body: { name: "X", account_status: 3, currency: "USD", tos_accepted: {} } }],
      [/222\/subscribed_apps/, { body: { data: [] } }],
      [/222\?fields=name%2Cleadgen_tos_accepted/, { body: { name: "Topsqill", leadgen_tos_accepted: false } }],
    );
    const items = await metaReadiness(ctx, s);
    expect(items.find((i) => i.key === "meta.permissions")!.detail).toContain("leads_retrieval");
    expect(state(items, "meta.account")).toBe("fail");
    expect(state(items, "meta.currency")).toBe("fail");
    expect(state(items, "meta.audienceTerms")).toBe("warn");
    expect(items.find((i) => i.key === "meta.leadTerms")).toMatchObject({ state: "fail" });
    expect(items.find((i) => i.key === "meta.pageLeads")).toMatchObject({ state: "fail", action: "subscribe-page" });
    expect(state(items, "meta.webhook")).toBe("warn");   // verify word set, no lead yet
  });

  it("fails when the app secret is missing (every lead webhook would be refused)", async () => {
    healthyMeta();
    fakeEnv.META_APP_SECRET = undefined;
    try {
      const items = await metaReadiness(ctx, s, "2026-12-01T10:00:00Z");
      expect(items.find((i) => i.key === "meta.appSecret")).toMatchObject({ state: "fail" });
    } finally { fakeEnv.META_APP_SECRET = "app-secret"; }
  });

  it("says what's missing when nothing is set up", async () => {
    const items = await metaReadiness(null, normaliseAds({}));
    expect(items[0]).toMatchObject({ key: "meta.setup", state: "fail" });
    expect(items[0].detail).toContain("ad account id");
  });
});

describe("ad links", () => {
  it("passes when the site's privacy page opens, fails with the fix when it doesn't", async () => {
    expect((await siteReadiness())[0].state).toBe("ok");
    routes.push([/site\.example/, { status: 404, body: {} }]);
    const [i] = await siteReadiness();
    expect(i).toMatchObject({ state: "fail" });
    expect(i.fix).toContain("WEB_URL");
  });
});

describe("payments and the overall line", () => {
  it("reads Razorpay keys and flags a missing webhook secret", async () => {
    routes.push([/razorpay/, { body: { items: [] } }]);
    const items = await paymentsReadiness(s);
    expect(state(items, "pay.keys")).toBe("ok");
    expect(state(items, "pay.webhook")).toBe("warn");
  });
  it("is ready when Meta works and payments do, and asks to switch ads on", () => {
    const base = [{ key: "meta.account", group: "meta", label: "", state: "ok" }, { key: "pay.keys", group: "payments", label: "", state: "ok" }] as never;
    expect(overall(base, true).state).toBe("ok");
    expect(overall(base, false).state).toBe("warn");
    expect(overall([...(base as never[]), { key: "meta.pageLeads", group: "meta", label: "", state: "fail" }] as never, true).state).toBe("fail");
  });
});

describe("connection health alerts", () => {
  function store() {
    let value: Record<string, unknown> | null = null;
    const notes: string[] = [];
    const q = (async (text: string, params: unknown[] = []) => {
      if (text.startsWith("select value from app_settings")) return value ? [{ value }] : [];
      if (text.startsWith("insert into app_settings")) { value = JSON.parse(String(params[0])); return []; }
      if (text.startsWith("select id from users")) return [{ id: "admin1" }];
      return [];
    }) as never;
    const notify = (async (n: { title: string }) => { notes.push(n.title); }) as never;
    return { q, notify, notes, get: () => value as Record<string, any> };
  }
  const t0 = Date.UTC(2026, 11, 7, 6);

  it("alerts admins once when a platform stays broken for over an hour, then again after a day", async () => {
    const st = store();
    await recordHealth(st.q, "meta", null, st.notify, t0);
    expect((await recordHealth(st.q, "meta", "Meta: oops", st.notify, t0 + 30 * 60_000)).alerted).toBe(false);
    expect((await recordHealth(st.q, "meta", "Meta: oops", st.notify, t0 + 2 * 3_600_000)).alerted).toBe(true);
    expect((await recordHealth(st.q, "meta", "Meta: oops", st.notify, t0 + 3 * 3_600_000)).alerted).toBe(false);
    expect((await recordHealth(st.q, "meta", "Meta: oops", st.notify, t0 + 27 * 3_600_000)).alerted).toBe(true);
    expect(st.notes).toEqual(["Ads connection problem: Facebook/Instagram", "Ads connection problem: Facebook/Instagram"]);
  });

  it("alerts at once for a dead token, and clears when it works again", async () => {
    const st = store();
    await recordHealth(st.q, "meta", null, st.notify, t0);
    expect((await recordHealth(st.q, "meta", "Meta: Topsqill's Meta token has expired or was revoked.", st.notify, t0 + 60_000)).alerted).toBe(true);
    await recordHealth(st.q, "meta", null, st.notify, t0 + 120_000);
    expect(st.get().meta).toMatchObject({ error: null, alertedAt: null });
  });

  it("passes the webhook on a delivered test lead that matched no campaign, and shows a read error", async () => {
    healthyMeta();
    const test = await metaReadiness(ctx, s, null, { at: "2026-12-07T09:30:00Z", leadId: "9", result: "no-campaign" });
    expect(test.find((i) => i.key === "meta.webhook")).toMatchObject({ state: "ok" });
    expect(test.find((i) => i.key === "meta.webhook")!.detail).toContain("09:30 UTC");
    const bad = await metaReadiness(ctx, s, "2026-12-01T10:00:00Z", { at: "2026-12-07T09:30:00Z", result: "error", error: "Meta: no permission" });
    expect(bad.find((i) => i.key === "meta.webhook")).toMatchObject({ state: "warn" });
    expect(bad.find((i) => i.key === "meta.webhook")!.detail).toContain("no permission");
  });

  it("stores the last webhook delivery", async () => {
    const calls: unknown[][] = [];
    await recordWebhookDelivery((async (sql: string, p?: unknown[]) => { calls.push([sql, p]); return []; }) as never, { at: "2026-12-07T09:30:00Z", leadId: "9", result: "added" });
    expect(String(calls[0][0])).toContain("ads_webhook");
    expect(JSON.parse((calls[0][1] as string[])[0])).toMatchObject({ meta: { leadId: "9", result: "added" } });
  });
});
