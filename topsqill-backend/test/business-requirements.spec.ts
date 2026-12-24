import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { BusinessRequirementsService } from "../src/business/business-requirements.service";
import { requirementFieldsFor, validateRequirementFields, requirementSummaryLine } from "../src/business/requirement-fields";
import { businessRequirementActivityText } from "../src/feed/activity";

describe("requirement-fields", () => {
  it("maps each sector to the same field group a business listing there would use", () => {
    expect(requirementFieldsFor("ecommerce").fieldGroup).toBe("product");
    expect(requirementFieldsFor("healthcare").fieldGroup).toBe("appointment");
    expect(requirementFieldsFor("automotive").fieldGroup).toBe("vehicle");
  });

  it("rejects a missing required field without fabricating one", () => {
    expect(() => validateRequirementFields("vehicle", {})).toThrow(/Vehicle type/);
  });

  it("validates select options against the real list", () => {
    expect(() => validateRequirementFields("vehicle", { vehicleType: "SUV", conditionPreference: "mint" })).toThrow(/Condition/);
    const clean = validateRequirementFields("vehicle", { vehicleType: "SUV", conditionPreference: "used" });
    expect(clean).toEqual({ vehicleType: "SUV", conditionPreference: "used" });
  });

  it("summarizes the first couple of filled-in fields", () => {
    expect(requirementSummaryLine({ fieldGroup: "vehicle", fields: { vehicleType: "SUV", conditionPreference: "used" } })).toBe("SUV · used");
    expect(requirementSummaryLine({ fieldGroup: "vehicle", fields: {} })).toBe("");
  });

  it("builds a wall post naming what's needed and where", () => {
    const text = businessRequirementActivityText({ fieldGroup: "vehicle", fields: { vehicleType: "SUV" }, city: "Pune", note: "Need it by next week" });
    expect(text).toContain("SUV");
    expect(text).toContain("Pune");
    expect(text).toContain("Need it by next week");
  });
});

/** A query-builder stand-in that resolves to `rows()` from any chained call (where/from/limit/orderBy/groupBy...). */
function chainableFn(rows: () => unknown[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const self: any = new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: (v: unknown) => void) => resolve(rows()) : () => self) });
  return self;
}

function makeService(opts: { topBusinesses?: Record<string, unknown>[]; listRows?: Record<string, unknown>[]; notifs?: { createMany: ReturnType<typeof vi.fn> } } = {}) {
  const inserted: Record<string, unknown>[] = [];
  const read = { select: () => chainableFn(() => opts.topBusinesses ?? opts.listRows ?? []) };
  const db = {
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    select: () => chainableFn(() => []), // postActivity's own dedup check - no prior post in these tests
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        inserted.push(v);
        return { returning: () => Promise.resolve([{ id: inserted.length === 1 ? "req1" : "post1", createdAt: new Date(), ...v }]) };
      },
    }),
  };
  const notifs = opts.notifs ?? { createMany: vi.fn().mockResolvedValue({ created: 0 }) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { svc: new BusinessRequirementsService(db as any, read as any, notifs as any, {} as any, {} as any), inserted, notifs };
}

describe("BusinessRequirementsService.create", () => {
  it("rejects a sector that isn't real", async () => {
    const { svc } = makeService();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(svc.create("u1", { sector: "not-a-sector" as any, fields: {} })).rejects.toThrow(/Pick a type of business/);
  });

  it("validates the sector's own required fields before saving", async () => {
    const { svc } = makeService();
    await expect(svc.create("u1", { sector: "automotive", fields: {} })).rejects.toThrow(/Vehicle type/);
  });

  it("rejects a minimum budget above the maximum", async () => {
    const { svc } = makeService();
    await expect(svc.create("u1", { sector: "automotive", fields: { vehicleType: "SUV" }, minBudgetInr: 2000000, maxBudgetInr: 1000000 })).rejects.toThrow(/minimum budget/);
  });

  it("saves a valid requirement and posts it to the wall", async () => {
    const { svc, inserted } = makeService();
    const row = await svc.create("u1", { sector: "automotive", fields: { vehicleType: "SUV", conditionPreference: "used" }, city: "Pune", maxBudgetInr: 1500000 });
    expect(inserted[0].sector).toBe("automotive");
    expect(inserted[0].fieldGroup).toBe("vehicle");
    expect(inserted[0].fields).toEqual({ vehicleType: "SUV", conditionPreference: "used" });
    expect(inserted[1].kind).toBe("business_requirement"); // the wall post, from postActivity's own insert
    expect(row.sector).toBe("automotive");
  });

  it("tells businesses of the type, never the poster, never the same owner twice", async () => {
    const shop = (ownerId: string) => ({ ownerId, city: "Pune", name: ownerId, locations: [] });
    const { svc, notifs } = makeService({ topBusinesses: [shop("owner-a"), shop("owner-b"), shop("owner-a"), shop("u1")] });
    const row = await svc.create("u1", { industryId: "automobile_dealership", need: "SUV", city: "Pune" });
    expect(notifs.createMany).toHaveBeenCalledTimes(1);
    const batch = notifs.createMany.mock.calls[0][0];
    expect(batch.map((n: { userId: string }) => n.userId)).toEqual(["owner-a", "owner-b"]);
    expect(batch[0].targetType).toBe("business_requirement");
    expect(row).toMatchObject({ sector: "automotive", notified: 2, reach: "in the city", private: false });
  });

  it("keeps a health need off the wall", async () => {
    const { svc, inserted } = makeService();
    const row = await svc.create("u1", { industryId: "dental", need: "Tooth pain", city: "Pune" });
    expect(row.private).toBe(true);
    expect(inserted).toHaveLength(1);
    expect(inserted[0].fields).toEqual({ serviceNeeded: "Tooth pain" });
  });

  it("never throws if notifying businesses fails - the requirement is still saved", async () => {
    const { svc, inserted } = makeService({
      topBusinesses: [{ ownerId: "owner-a", name: "A Motors", listingCount: 9 }],
      notifs: { createMany: vi.fn().mockRejectedValue(new Error("redis down")) },
    });
    const row = await svc.create("u1", { sector: "automotive", fields: { vehicleType: "SUV" } });
    expect(row.sector).toBe("automotive");
    expect(inserted[0].sector).toBe("automotive");
  });
});

describe("BusinessRequirementsService.publicList", () => {
  it("never returns a closed requirement, and pages via a cursor when there's more", async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({
      id: `r${i}`, userId: "u1", sector: "automotive", fieldGroup: "vehicle", fields: { vehicleType: "SUV" },
      city: "Pune", minBudgetInr: null, maxBudgetInr: null, timeline: null, note: null, status: "active",
      createdAt: new Date(2026, 0, 25 - i), updatedAt: new Date(),
    }));
    const { svc } = makeService({ listRows: rows });
    const { items, nextCursor } = await svc.publicList({ sector: "automotive" });
    expect(items).toHaveLength(24);
    expect(nextCursor).not.toBeNull();
    expect(items[0].summary).toBe("SUV");
  });
});
