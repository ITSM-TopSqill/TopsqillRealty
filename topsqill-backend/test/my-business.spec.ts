import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { isSeller, assertSeller, isRealEstateSeller } from "../src/auth/roles";
import { BusinessService } from "../src/business/business.service";
import { LeadsService } from "../src/leads/leads.service";
import { JobsService } from "../src/jobs/jobs.service";
import { BusinessListingsService } from "../src/business/business-listings.service";

/** A query-builder stand-in: each select() call resolves to the next fixture in `queue`. */
function queued(queue: unknown[][]) {
  return {
    select: () => {
      const rows = queue.shift() ?? [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const self: any = new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: (v: unknown) => void) => resolve(rows) : () => self) });
      return self;
    },
  };
}

describe("roles", () => {
  it("treats every type except buyer as a seller, and admins as sellers", () => {
    expect(isSeller({ type: "buyer", isAdmin: false })).toBe(false);
    expect(isSeller({ type: "seller", isAdmin: false })).toBe(true);
    expect(isSeller({ type: "dealer", isAdmin: false })).toBe(true);
    expect(isSeller({ type: "builder", isAdmin: false })).toBe(true);
    expect(isSeller({ type: "buyer", isAdmin: true })).toBe(true);
    expect(isSeller(null)).toBe(false);
  });

  it("blocks buyers from seller-only actions with a clear message", () => {
    expect(() => assertSeller({ type: "buyer", isAdmin: false }, "create a business")).toThrow(/Only seller accounts can create a business/);
    expect(() => assertSeller({ type: "seller", isAdmin: false })).not.toThrow();
  });

  it("only dealers and builders count as real estate sellers", () => {
    expect(isRealEstateSeller({ type: "dealer" })).toBe(true);
    expect(isRealEstateSeller({ type: "builder" })).toBe(true);
    expect(isRealEstateSeller({ type: "seller" })).toBe(false);
  });
});

function businessSvc(queue: unknown[][], leads?: { capture: ReturnType<typeof vi.fn> }) {
  const updates: Record<string, unknown>[] = [];
  const db = {
    update: () => ({ set: (v: Record<string, unknown>) => { updates.push(v); return { where: () => ({ returning: () => Promise.resolve([{ id: "b1", mediaIds: [], industryId: "electronics", ...v }]) }) }; } }),
  };
  const mediaSvc = { publicView: (m: { id: string }) => m };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const svc = new BusinessService(db as any, queued(queue) as any, {} as any, mediaSvc as any, (leads ?? { capture: vi.fn() }) as any);
  return { svc, updates };
}

describe("BusinessService - My Business management", () => {
  it("refuses to edit or pause a business the caller doesn't own", async () => {
    const { svc } = businessSvc([[], []]);
    await expect(svc.update("u2", "b1", { name: "Hijacked" })).rejects.toThrow(/could not be found/);
    await expect(svc.setStatus("u2", "b1", "paused")).rejects.toThrow(/could not be found/);
  });

  it("only changes the fields sent when editing", async () => {
    const { svc, updates } = businessSvc([[{ id: "b1", ownerId: "u1" }]]);
    await svc.update("u1", "b1", { city: "Pune" });
    expect(updates[0].city).toBe("Pune");
    expect("description" in updates[0]).toBe(false);
    expect("name" in updates[0]).toBe(false);
  });

  it("pauses an owned business", async () => {
    const { svc, updates } = businessSvc([[{ id: "b1", ownerId: "u1" }]]);
    const res = await svc.setStatus("u1", "b1", "paused");
    expect(updates[0].status).toBe("paused");
    expect(res.status).toBe("paused");
  });

  it("hides a paused business from everyone except its owner", async () => {
    const paused = { id: "b1", ownerId: "u1", status: "paused", mediaIds: [], industryId: "electronics" };
    await expect(businessSvc([[paused]]).svc.get("b1", "u2")).rejects.toThrow(/could not be found/);
    await expect(businessSvc([[paused]]).svc.get("b1", undefined)).rejects.toThrow(/could not be found/);
    const own = await businessSvc([[paused]]).svc.get("b1", "u1");
    expect(own.isOwner).toBe(true);
  });
});

describe("BusinessService.enquire", () => {
  const active = { id: "b1", name: "Pastry Co", ownerId: "owner", status: "active" };

  it("files the enquiry as a lead on that business, owned by the business owner", async () => {
    const capture = vi.fn().mockResolvedValue({ lead: { id: "lead1" }, duplicate: false });
    const { svc } = businessSvc([[active], [{ name: "Asha", phone: "+919800000000", email: "a@x.in", city: "Pune" }]], { capture });
    const res = await svc.enquire("buyer", "b1", { message: "Do you deliver to Pune?" });
    expect(res.leadId).toBe("lead1");
    expect(capture).toHaveBeenCalledWith("owner", expect.objectContaining({ businessId: "b1", source: "topsqill", sourceDetail: "Enquiry about Pastry Co (business page)", name: "Asha", note: "Do you deliver to Pune?" }));
  });

  it("refuses an enquiry to your own business", async () => {
    await expect(businessSvc([[active]]).svc.enquire("owner", "b1", { message: "hi" })).rejects.toThrow(/your own business/);
  });

  it("refuses an enquiry to a paused business", async () => {
    await expect(businessSvc([[{ ...active, status: "paused" }]]).svc.enquire("buyer", "b1", { message: "hi" })).rejects.toThrow(/could not be found/);
  });

  it("refuses a listing that belongs to a different business", async () => {
    await expect(businessSvc([[active], []]).svc.enquire("buyer", "b1", { message: "hi", businessListingId: "other" })).rejects.toThrow(/isn't part of this business/);
  });
});

describe("LeadsService.scopeWhere", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const make = (queue: unknown[][]) => new LeadsService({} as any, queued(queue) as any, {} as any, {} as any);

  it("returns no extra filter without a scope (today's behaviour)", async () => {
    expect(await make([]).scopeWhere("u1", undefined)).toEqual([]);
  });

  it("scopes to the real estate group without touching the database", async () => {
    expect(await make([]).scopeWhere("u1", "realestate")).toHaveLength(1);
  });

  it("refuses a business the caller doesn't own", async () => {
    await expect(make([[]]).scopeWhere("u1", "someone-elses")).rejects.toThrow(/could not be found/);
  });

  it("scopes to an owned business", async () => {
    expect(await make([[{ id: "b1" }]]).scopeWhere("u1", "b1")).toHaveLength(1);
  });
});

describe("JobsService - jobs belong to a business", () => {
  function jobsSvc(queue: unknown[][]) {
    const inserted: Record<string, unknown>[] = [];
    const db = {
      insert: () => ({ values: (v: Record<string, unknown>) => { inserted.push(v); return { returning: () => Promise.resolve([{ ...v, status: "draft" }]) }; } }),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { svc: new JobsService(db as any, queued(queue) as any, {} as any, {} as any, {} as any), inserted };
  }

  it("makes a business seller pick one of their businesses", async () => {
    await expect(jobsSvc([]).svc.create({ id: "u1", type: "seller", isAdmin: false }, { title: "Sales" })).rejects.toThrow(/Pick which of your businesses/);
  });

  it("refuses a business the seller doesn't own", async () => {
    await expect(jobsSvc([[]]).svc.create({ id: "u1", type: "seller", isAdmin: false }, { title: "Sales", businessId: "not-mine" })).rejects.toThrow(/business you own/);
  });

  it("posts under the owned business, using its name as the company", async () => {
    const { svc, inserted } = jobsSvc([[{ id: "b1", name: "Trustworthy Gadgets Co", status: "active" }], [{ name: "Me", agency: null }]]);
    await svc.create({ id: "u1", type: "seller", isAdmin: false }, { title: "Sales", businessId: "b1" });
    expect(inserted[0].businessId).toBe("b1");
    expect(inserted[0].company).toBe("Trustworthy Gadgets Co");
  });

  it("posts a dealer's job under their real estate business when they don't pick one", async () => {
    const inserted: Record<string, unknown>[] = [];
    const db = {
      // realtyBusinessFor() finds the dealer's existing real estate business.
      select: () => queued([[{ id: "re1" }]]).select(),
      insert: () => ({ values: (v: Record<string, unknown>) => { inserted.push(v); return { returning: () => Promise.resolve([{ ...v, status: "draft" }]) }; } }),
    };
    const queue = [[{ id: "re1", name: "Ravi Real Estate", status: "active" }], [{ name: "Ravi", agency: "Ravi Realty" }]];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new JobsService(db as any, queued(queue) as any, {} as any, {} as any, {} as any);
    await svc.create({ id: "u1", type: "dealer", isAdmin: false }, { title: "Sales" });
    expect(inserted[0].businessId).toBe("re1");
    expect(inserted[0].company).toBe("Ravi Real Estate");
  });
});

describe("BusinessListingsService.publicGet - a listing's own public page", () => {
  const row = (listingStatus: string, businessStatus: string) => ({
    listing: { id: "l1", ownerId: "owner", businessId: "b1", name: "Chocolate Truffle Cake", fieldGroup: "booking", status: listingStatus,
      fields: { priceInr: 1200, highlights: "Eggless option" }, description: null, mediaIds: [], createdAt: new Date() },
    business: { id: "b1", name: "Test Pastry Co", industryId: "restaurants_cafes", status: businessStatus, city: "Mumbai", mediaIds: [] },
  });
  const make = (r: unknown) => new BusinessListingsService({} as never, queued([[r]]) as never, { publicView: (m: unknown) => m } as never);

  it("shows a live listing to anyone, with its fields labelled", async () => {
    const res = await make(row("active", "active")).publicGet("l1", undefined);
    expect(res.name).toBe("Chocolate Truffle Cake");
    expect(res.details.map((d: { label: string }) => d.label)).toEqual(["Price", "Highlights"]);
    expect(res.business.name).toBe("Test Pastry Co");
    expect(res.isOwner).toBe(false);
  });

  it("hides an unpublished listing, or one of a paused business, from everyone but its owner", async () => {
    await expect(make(row("paused", "active")).publicGet("l1", "buyer")).rejects.toThrow(/could not be found/);
    await expect(make(row("active", "paused")).publicGet("l1", undefined)).rejects.toThrow(/could not be found/);
    expect((await make(row("paused", "active")).publicGet("l1", "owner")).isOwner).toBe(true);
  });
});
