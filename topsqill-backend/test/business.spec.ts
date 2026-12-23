import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { INDUSTRIES, industryById, industriesBySector, recommendationsFor } from "../src/business/industries";
import { BusinessService } from "../src/business/business.service";
import { GenericCampaignsService } from "../src/business/generic-campaigns.service";

describe("universal industry taxonomy", () => {
  it("covers every industry with a non-empty objective, conversion event and dashboard KPI list", () => {
    for (const i of INDUSTRIES) {
      expect(i.objectives.length).toBeGreaterThan(0);
      expect(i.conversionEvents.length).toBeGreaterThan(0);
      expect(i.dashboardKpis.length).toBeGreaterThan(0);
    }
  });

  it("has no duplicate industry ids", () => {
    const ids = INDUSTRIES.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("falls back to 'other' for an unknown industry id, never fabricating a match", () => {
    const rec = recommendationsFor("some-made-up-industry");
    expect(rec.industry.id).toBe("other");
  });

  it("flags sensitive categories (finance, healthcare) with a compliance note", () => {
    const rec = recommendationsFor("insurance");
    expect(rec.sensitive).toBe(true);
    expect(rec.complianceNote).toBeTruthy();
  });

  it("does not flag an ordinary category as sensitive", () => {
    const rec = recommendationsFor("ecommerce_general");
    expect(rec.sensitive).toBe(false);
    expect(rec.complianceNote).toBeNull();
  });

  it("groups industries by sector with every industry accounted for", () => {
    const groups = industriesBySector();
    const total = groups.reduce((n, g) => n + g.industries.length, 0);
    expect(total).toBe(INDUSTRIES.length);
  });

  it("industryById returns null for an unknown id (caller decides the fallback)", () => {
    expect(industryById("nope")).toBeNull();
    expect(industryById("saas")?.label).toBe("SaaS & software companies");
  });
});

function makeBusinessService(claudeAvailable: boolean, opts: { business?: Record<string, unknown> | null; media?: Record<string, unknown>[]; businesses?: Record<string, unknown>[] } = {}) {
  const inserted: Record<string, unknown>[] = [];
  const read = {
    select: () => ({
      from: () => ({
        // Three call shapes share this one where(): awaited directly it's a media lookup
        // (ownMedia/mediaFor - no DB-level FK here, just an id-in-list check), .limit(1) is
        // the single-business-row lookup, .orderBy().limit() is the sector-browse list.
        where: () => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const thenable: any = Promise.resolve(opts.media ?? []);
          thenable.limit = () => Promise.resolve(opts.business !== undefined ? (opts.business ? [opts.business] : []) : []);
          thenable.orderBy = () => ({ limit: () => Promise.resolve(opts.businesses ?? []) });
          return thenable;
        },
      }),
    }),
  };
  const db = {
    insert: () => ({ values: (v: Record<string, unknown>) => { inserted.push(v); return { returning: () => Promise.resolve([{ id: "biz1", mediaIds: [], ...v }]) }; } }),
  };
  const claude = { available: claudeAvailable, enabledFor: vi.fn().mockResolvedValue(claudeAvailable), json: vi.fn() };
  const mediaSvc = { publicView: (m: { id: string }) => ({ id: m.id, urls: { card_jpeg: `https://cdn/${m.id}.jpg` } }) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { svc: new BusinessService(db as any, read as any, claude as any, mediaSvc as any, {} as any), claude, inserted };
}

describe("BusinessService.draftFromDescription", () => {
  it("falls back to a low-confidence 'other' draft without fabricating an industry when AI is off", async () => {
    const { svc } = makeBusinessService(false);
    const draft = await svc.draftFromDescription("u1", "We sell handmade candles online.");
    expect(draft.industryId).toBe("other");
    expect(draft.industryGuess.confidence).toBe("low");
    expect(draft.description).toContain("candles");
  });

  it("rejects an empty description instead of guessing", async () => {
    const { svc } = makeBusinessService(false);
    await expect(svc.draftFromDescription("u1", "   ")).rejects.toThrow();
  });
});

describe("BusinessService.create - gallery and trust fields", () => {
  it("only keeps media this owner actually has, never someone else's or a private file - first item is the cover", async () => {
    const { svc, inserted } = makeBusinessService(false, { media: [{ id: "m1", ownerId: "u1", groupName: "logo" }, { id: "m2", ownerId: "u1", groupName: null }] });
    const row = await svc.create("u1", { name: "StrideWell", industryId: "ecommerce_general", mediaIds: ["m1", "m2"] });
    expect(inserted[0].mediaIds).toEqual(["m1", "m2"]);
    expect(row.cover).toEqual({ id: "m1", urls: { card_jpeg: "https://cdn/m1.jpg" } });
    expect(row.media).toHaveLength(2);
  });

  it("drops media that belongs to someone else or is private", async () => {
    const { svc, inserted } = makeBusinessService(false, { media: [{ id: "m1", ownerId: "someone-else", groupName: null }, { id: "m2", ownerId: "u1", groupName: "private" }] });
    await svc.create("u1", { name: "StrideWell", industryId: "ecommerce_general", mediaIds: ["m1", "m2"] });
    expect(inserted[0].mediaIds).toEqual([]);
  });

  it("saves location and trust-signal fields, rejecting an implausible founded year", async () => {
    const { svc, inserted } = makeBusinessService(false, {});
    const row = await svc.create("u1", {
      name: "StrideWell", industryId: "ecommerce_general", city: "Mumbai", address: "123 MG Road",
      website: "https://stridewell.example", registrationNo: "GST123", foundedYear: 2045, socialLinks: ["https://instagram.com/stridewell", "  "],
    });
    expect(inserted[0].city).toBe("Mumbai");
    expect(inserted[0].address).toBe("123 MG Road");
    expect(inserted[0].website).toBe("https://stridewell.example");
    expect(inserted[0].registrationNo).toBe("GST123");
    expect(inserted[0].foundedYear).toBeNull(); // 2045 is beyond the current year, so it's dropped rather than trusted blindly
    expect(inserted[0].socialLinks).toEqual(["https://instagram.com/stridewell"]); // the blank entry is dropped
    expect(row.name).toBe("StrideWell");
  });
});

describe("BusinessService.get - public page", () => {
  const biz = { id: "b1", ownerId: "u1", industryId: "ecommerce_general", mediaIds: [], status: "active" };

  it("reports isOwner: true for the owner", async () => {
    const { svc } = makeBusinessService(false, { business: biz });
    expect((await svc.get("b1", "u1")).isOwner).toBe(true);
  });

  it("is readable by a different signed-in user, with isOwner: false", async () => {
    const { svc } = makeBusinessService(false, { business: biz });
    expect((await svc.get("b1", "someone-else")).isOwner).toBe(false);
  });

  it("is readable with no signed-in user at all (public, anonymous), with isOwner: false", async () => {
    const { svc } = makeBusinessService(false, { business: biz });
    expect((await svc.get("b1", undefined)).isOwner).toBe(false);
  });

  it("rejects an id that doesn't exist", async () => {
    const { svc } = makeBusinessService(false, { business: null });
    await expect(svc.get("nope", "u1")).rejects.toThrow();
  });
});

describe("BusinessService.publicBySector", () => {
  it("lists businesses with a resolved cover and industry label, newest first", async () => {
    const rows = [{ id: "b1", name: "StrideWell", industryId: "ecommerce_general", mediaIds: [], createdAt: new Date() }];
    const { svc } = makeBusinessService(false, { businesses: rows });
    const { items } = await svc.publicBySector({ sector: "ecommerce" });
    expect(items).toEqual([{ id: "b1", name: "StrideWell", industryId: "ecommerce_general", industryLabel: expect.any(String), cover: null }]);
  });

  it("returns an empty page rather than throwing when nothing matches", async () => {
    const { svc } = makeBusinessService(false, { businesses: [] });
    expect(await svc.publicBySector({ sector: "finance" })).toEqual({ items: [], nextCursor: null });
  });
});

describe("GenericCampaignsService.create", () => {
  it("rejects an objective that isn't recommended for the business's industry", async () => {
    const business = { id: "b1", ownerId: "u1", industryId: "ecommerce_general" };
    const read = { select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([business]) }) }) }) };
    const db = { insert: vi.fn() };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new GenericCampaignsService(db as any, read as any);
    await expect(svc.create("u1", {
      businessId: "b1", name: "Launch", objective: "Appointment bookings", conversionEvent: "Purchases", budgetInr: 5000,
    })).rejects.toThrow(/recommended for/);
  });

  it("rejects a non-positive budget", async () => {
    const business = { id: "b1", ownerId: "u1", industryId: "ecommerce_general" };
    const read = { select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([business]) }) }) }) };
    const db = { insert: vi.fn() };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new GenericCampaignsService(db as any, read as any);
    await expect(svc.create("u1", {
      businessId: "b1", name: "Launch", objective: "Sales", conversionEvent: "Purchases", budgetInr: 0,
    })).rejects.toThrow(/Budget/);
  });
});
