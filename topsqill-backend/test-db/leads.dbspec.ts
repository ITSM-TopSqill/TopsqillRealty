import { describe, it, expect, afterAll } from "vitest";
import { pool, q, db, user, business, notifs } from "./helpers";
import { LeadsService } from "../src/leads/leads.service";
import { IngestService } from "../src/leads/ingest.service";

afterAll(() => pool.end());

const cache = { wrap: async (_k: string, _t: number, fn: () => unknown) => fn(), invalidate: async () => undefined };
function services() {
  const n = notifs();
  const leads = new LeadsService(db as never, db as never, n as never, cache as never);
  return { n, leads, ingest: new IngestService(db as never, db as never, leads) };
}
const leadsOf = (businessId: string) => q<{ id: string; name: string; phone: string; source: string; source_detail: string; business_id: string; budget_max: string | null }>(
  "select id, name, phone, source, source_detail, business_id, budget_max from leads where business_id = $1 order by created_at", [businessId]);

describe("lead intake from portals and tools (real database)", () => {
  it("a partner's lead lands on that business's board, named after the partner", async () => {
    const { ingest } = services();
    const owner = await user(); const biz = await business(owner, "Sky Realty");
    const src = await ingest.createSource(owner, "portal_99acres", "99acres", {}, "owner", biz);
    const r = await ingest.partnerLeads(src.apiKey, { customer_name: "Asha", mobile: "9876543210", project_name: "Sky Towers", budget: "80 lakh" });
    expect(r).toMatchObject({ ok: true, duplicate: false });
    const [lead] = await leadsOf(biz);
    expect(lead).toMatchObject({ name: "Asha", phone: "+919876543210", source: "portal_99acres", source_detail: "99acres · Sky Towers", business_id: biz, budget_max: "8000000" });
  });

  it("the same buyer enquiring again is merged, not a second lead", async () => {
    const { ingest } = services();
    const owner = await user(); const biz = await business(owner);
    const src = await ingest.createSource(owner, "other", "Zbrick", {}, "owner", biz);
    const a = await ingest.partnerLeads(src.apiKey, { name: "Ravi", phone: "9123456789" });
    const b = await ingest.partnerLeads(src.apiKey, { name: "Ravi K", phone: "+91 91234 56789" });
    expect(b).toMatchObject({ leadId: a.leadId, duplicate: true });
    expect(await leadsOf(biz)).toHaveLength(1);
  });

  it("leads never cross businesses: one buyer enquiring two businesses is two leads", async () => {
    const { ingest } = services();
    const owner = await user(); const one = await business(owner, "One"); const two = await business(owner, "Two");
    const s1 = await ingest.createSource(owner, "other", "Tool A", {}, "owner", one);
    const s2 = await ingest.createSource(owner, "other", "Tool B", {}, "owner", two);
    await ingest.partnerLeads(s1.apiKey, { name: "Meena", phone: "9000011111" });
    await ingest.partnerLeads(s2.apiKey, { name: "Meena", phone: "9000011111" });
    expect(await leadsOf(one)).toHaveLength(1);
    expect(await leadsOf(two)).toHaveLength(1);
  });

  it("a paused source refuses leads; a replaced key stops working; a removed source keeps its leads", async () => {
    const { ingest } = services();
    const owner = await user(); const biz = await business(owner);
    const src = await ingest.createSource(owner, "other", "Partner", {}, "owner", biz);
    await ingest.partnerLeads(src.apiKey, { name: "Kept", phone: "9000022222" });
    await ingest.updateSource(owner, src.id, { enabled: false });
    await expect(ingest.partnerLeads(src.apiKey, { name: "X", phone: "9000033333" })).rejects.toThrow(/paused/);
    await ingest.updateSource(owner, src.id, { enabled: true });
    const fresh = await ingest.rotateKey(owner, src.id);
    await expect(ingest.partnerLeads(src.apiKey, { name: "X", phone: "9000033333" })).rejects.toThrow(/isn't valid/);
    await ingest.partnerLeads(fresh.apiKey, { name: "New key", phone: "9000044444" });
    await ingest.removeSource(owner, src.id);
    await expect(ingest.partnerPing(fresh.apiKey)).rejects.toThrow(/isn't valid/);
    expect((await leadsOf(biz)).map((l) => l.name)).toEqual(["Kept", "New key"]);
  });

  it("another member can't manage or list my sources", async () => {
    const { ingest } = services();
    const owner = await user(); const other = await user(); const biz = await business(owner);
    const src = await ingest.createSource(owner, "other", "Mine", {}, "owner", biz);
    await expect(ingest.updateSource(other, src.id, { enabled: false })).rejects.toThrow(/could not be found/);
    await expect(ingest.listSources(other, biz)).rejects.toThrow(/could not be found/);
    await expect(ingest.createSource(other, "other", "Theirs", {}, "owner", biz)).rejects.toThrow(/could not be found/);
  });

  it("a batch saves the good leads and reports the bad ones; every attempt is in the delivery log", async () => {
    const { ingest } = services();
    const owner = await user(); const biz = await business(owner);
    const src = await ingest.createSource(owner, "website", "Website", {}, "owner", biz);
    const r = await ingest.partnerLeads(src.apiKey, { leads: [{ name: "Good", email: "good@example.com" }, { name: "No contact" }] });
    expect(r).toMatchObject({ ok: false, accepted: 1 });
    const log = await ingest.events(owner, src.id);
    expect(log.items.map((e) => e.status).sort()).toEqual(["created", "failed"]);
  });
});
