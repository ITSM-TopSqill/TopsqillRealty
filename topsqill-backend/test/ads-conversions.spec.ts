import { describe, it, expect, beforeEach, vi } from "vitest";

let dataset = "999";
vi.mock("../src/ads/secrets", () => ({ adsSecret: async (n: string) => (n === "meta-ads-token" ? "tok" : null) }));
vi.mock("../src/ads/settings", async (orig) => {
  const real = await orig<typeof import("../src/ads/settings")>();
  return { ...real, loadAds: async () => real.normaliseAds({ meta: { adAccountId: "111", pageId: "222", apiVersion: "v25.0", crmDatasetId: dataset, crmTestEventCode: "TEST1" } as never }) };
});

import { crmEventBody, setMetaRetryDelays } from "../src/ads/meta";
import { conversionFor, queueConversion, flushConversions } from "../src/ads/conversions";

type Call = { url: string; raw: string };
let calls: Call[] = [];
let fail = false;
beforeEach(() => {
  calls = []; fail = false; dataset = "999"; setMetaRetryDelays([0, 0]);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), raw: String(init?.body ?? "") });
    return fail ? new Response(JSON.stringify({ error: { message: "Invalid lead_id", code: 100 } }), { status: 400 }) : new Response(JSON.stringify({ events_received: 1 }));
  });
});

function fakePool(handler: (text: string, params: unknown[]) => unknown[]) {
  const sqls: { text: string; params: unknown[] }[] = [];
  const pool = { query: async (text: string, params: unknown[] = []) => { sqls.push({ text, params }); return { rows: handler(text, params) }; } };
  return { pool: pool as never, sqls };
}

const metaLead = { id: "L1", ownerId: "u1", source: "meta", externalId: "12345678901234567", campaignId: "c1", createdAt: new Date() };

describe("crmEventBody", () => {
  it("is Meta's Conversion Leads shape, with the 17-digit lead id kept exact as a number", () => {
    const body = crmEventBody({ eventName: "Site Visit", eventTime: new Date(1_700_000_000_000), metaLeadId: "12345678901234567", phone: "98765 43210", email: "A@b.co", testCode: "T1" });
    expect(body).toContain('"lead_id":12345678901234567');
    const j = JSON.parse(body);
    expect(j.test_event_code).toBe("T1");
    expect(j.data[0]).toMatchObject({ event_name: "Site Visit", event_time: 1_700_000_000, action_source: "system_generated",
      custom_data: { event_source: "crm", lead_event_source: "Topsqill" } });
    expect(j.data[0].user_data.em[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(j.data[0].user_data.ph[0]).toMatch(/^[0-9a-f]{64}$/);
  });
  it("leaves out contact fields it can't use and refuses a bad lead id", () => {
    expect(JSON.parse(crmEventBody({ eventName: "Lead", eventTime: new Date(), metaLeadId: "1234567890123" })).data[0].user_data).toEqual({ lead_id: 1234567890123 });
    expect(() => crmEventBody({ eventName: "Lead", eventTime: new Date(), metaLeadId: "abc" })).toThrow();
  });
});

describe("conversionFor", () => {
  it("maps CRM stages to Meta event names", () => {
    expect(conversionFor(metaLead, "new")?.eventName).toBe("Lead");
    expect(conversionFor(metaLead, "site_visit")?.eventName).toBe("Site Visit");
    expect(conversionFor(metaLead, "booked")?.eventName).toBe("Converted");
  });
  it("skips lost leads, leads not from a Meta form, and leads past Meta's 28 days", () => {
    expect(conversionFor(metaLead, "lost")).toBeNull();
    expect(conversionFor({ ...metaLead, source: "topsqill" }, "contacted")).toBeNull();
    expect(conversionFor({ ...metaLead, externalId: null }, "contacted")).toBeNull();
    expect(conversionFor({ ...metaLead, createdAt: new Date(Date.now() - 29 * 86_400_000) }, "contacted")).toBeNull();
  });
});

describe("queueConversion", () => {
  it("leaves out leads from a business's own ad account: the dataset is Topsqill's", async () => {
    const { pool, sqls } = fakePool(() => [{ id: "x" }]);
    const { queryOn } = await import("../src/ads/db");
    expect(await queueConversion(queryOn(pool), { ...metaLead, campaignId: "c1" }, "contacted")).toBe(false);
    expect(sqls.some((s) => s.text.startsWith("insert"))).toBe(false);
  });
  it("queues once per lead and stage", async () => {
    const { pool, sqls } = fakePool((t) => (t.includes("campaign_deliveries") ? [] : [{ id: "x" }]));
    const { queryOn } = await import("../src/ads/db");
    expect(await queueConversion(queryOn(pool), metaLead, "contacted")).toBe(true);
    const ins = sqls.find((s) => s.text.startsWith("insert into conversion_events"))!;
    expect(ins.text).toContain("on conflict (lead_id, stage) do nothing");
    expect(ins.params.slice(4)).toEqual(["contacted", "Contacted", "12345678901234567"]);
  });
});

describe("flushConversions", () => {
  const pending = [{ id: "e1", event_name: "Contacted", event_time: new Date(), meta_lead_id: "12345678901234567", attempts: 0, phone: "9876543210", email: null }];

  it("sends pending events to the CRM dataset with the test code and marks them sent", async () => {
    const { pool, sqls } = fakePool((t) => (t.startsWith("select e.*") ? pending : []));
    const r = await flushConversions(pool);
    expect(r).toMatchObject({ sent: 1, failed: 0, off: false });
    expect(calls[0].url).toContain("/v25.0/999/events");
    expect(JSON.parse(calls[0].raw).test_event_code).toBe("TEST1");
    expect(sqls.some((s) => s.text.includes("set status = 'sent'"))).toBe(true);
  });

  it("keeps a failed event pending with the error, and gives up after 5 tries", async () => {
    fail = true;
    const { pool, sqls } = fakePool((t) => (t.startsWith("select e.*") ? [{ ...pending[0], attempts: 4 }] : []));
    const r = await flushConversions(pool);
    expect(r.failed).toBe(1);
    const upd = sqls.find((s) => s.text.startsWith("update conversion_events set attempts"))!;
    expect(upd.params[1]).toBe(5);
    expect(upd.params[3]).toBe("failed");
    expect(String(upd.params[2])).toContain("Invalid lead_id");
  });

  it("does nothing until an admin sets the dataset", async () => {
    dataset = "";
    const { pool, sqls } = fakePool(() => pending);
    expect((await flushConversions(pool)).off).toBe(true);
    expect(sqls).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});
