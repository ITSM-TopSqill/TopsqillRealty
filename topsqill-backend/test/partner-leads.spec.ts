import { describe, it, expect, vi } from "vitest";
import { IngestService } from "../src/leads/ingest.service";

/** The service with the database parts stubbed: only the partner API's own rules run. */
function svc(src: Record<string, unknown> = {}) {
  const s = new IngestService(null as never, null as never, null as never) as unknown as Record<string, any>;
  const source = { id: "s1", source: "other", ingestKey: "k", enabled: true, businessId: "b1", name: "Zbrick", ...src };
  s.byKey = vi.fn(async (key?: string) => { if (key !== "k") throw new Error("bad key"); return source; });
  s.logEvent = vi.fn(async () => undefined);
  s.handle = vi.fn(async () => ({ ok: true, leadId: "L1", duplicate: false }));
  return s;
}

describe("partner lead API", () => {
  it("accepts one lead and returns its id", async () => {
    const s = svc();
    expect(await s.partnerLeads("k", { name: "Asha", phone: "9876543210" })).toEqual({ ok: true, leadId: "L1", duplicate: false });
  });
  it("refuses a lead with no name, or no phone and no email", async () => {
    const s = svc();
    await expect(s.partnerLeads("k", { phone: "9876543210" })).rejects.toThrow(/needs a name/);
    await expect(s.partnerLeads("k", { name: "Asha" })).rejects.toThrow(/needs a name/);
    expect(s.handle).not.toHaveBeenCalled();
  });
  it("refuses when the business has paused the source", async () => {
    await expect(svc({ enabled: false }).partnerLeads("k", { name: "Asha", phone: "9876543210" })).rejects.toThrow(/paused/);
  });
  it("takes a batch and reports each lead", async () => {
    const r = await svc().partnerLeads("k", { leads: [{ name: "Asha", phone: "9876543210" }, { name: "No contact" }] });
    expect(r.accepted).toBe(1);
    expect(r.results[1]).toMatchObject({ index: 1, ok: false });
  });
  it("caps a batch at 50", async () => {
    await expect(svc().partnerLeads("k", { leads: Array.from({ length: 51 }, () => ({ name: "A", phone: "9" })) })).rejects.toThrow(/at most 50/);
  });
  it("understands portal-style field names for any tool", () => {
    const s = svc();
    expect(s.parse("other", { customer_name: "Ravi", mobile: "9876543210", project_name: "Sky Towers", budget: "80 lakh" }))
      .toMatchObject({ name: "Ravi", phone: "9876543210", sourceDetail: "Sky Towers" });
    expect(s.parse("portal_99acres", { name: "Meena", contact_no: "9123456789", enquiry_id: "E9" }))
      .toMatchObject({ name: "Meena", phone: "9123456789", externalId: "E9" });
  });
});
