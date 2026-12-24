import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.JWT_SECRET ??= "x".repeat(40);
});

import { getTableName, type Table } from "drizzle-orm";
import { removePostsAbout } from "../src/feed/remove-posts";
import { BusinessService } from "../src/business/business.service";
import { BusinessRequirementsService } from "../src/business/business-requirements.service";
import { JobsService } from "../src/jobs/jobs.service";
import { LeadsService } from "../src/leads/leads.service";
import { ListingsService } from "../src/listings/listings.service";
import { FeedService } from "../src/feed/feed.service";

/**
 * One fake database for reads and writes: each select() resolves to the next fixture in `queue`,
 * and every delete/update is recorded by table name, so a test can see exactly what was removed.
 */
function fakeDb(queue: unknown[][]) {
  const deleted: string[] = [];
  const updated: { table: string; set: Record<string, unknown> }[] = [];
  const chain = (rows: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const self: any = new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: (v: unknown) => void) => resolve(rows) : () => self) });
    return self;
  };
  const db = {
    select: () => chain(queue.shift() ?? []),
    delete: (t: Table) => { deleted.push(getTableName(t)); return chain(undefined); },
    update: (t: Table) => ({ set: (set: Record<string, unknown>) => { updated.push({ table: getTableName(t), set }); return chain([{ id: "x", fieldGroup: "product", fields: {}, ...set }]); } }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { db, deleted, updated };
}

describe("removePostsAbout", () => {
  it("removes the posts about an item, their reposts, likes and comments", async () => {
    const { db, deleted } = fakeDb([[{ id: "p1" }], [{ id: "r1" }]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await removePostsAbout(db as any, "job", ["j1"]);
    expect(deleted).toEqual(["post_likes", "post_comments", "posts"]);
  });

  it("does nothing when no post mentions the item", async () => {
    const { db, deleted } = fakeDb([[]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await removePostsAbout(db as any, "job", ["j1"]);
    expect(deleted).toEqual([]);
  });
});

describe("deleting a business", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const svc = (db: unknown) => new BusinessService(db as any, db as any, {} as any, {} as any, {} as any);

  it("refuses someone who doesn't own it", async () => {
    const { db, deleted } = fakeDb([[]]);
    await expect(svc(db).remove("u2", "b1")).rejects.toThrow(/could not be found/);
    expect(deleted).toEqual([]);
  });

  it("removes its listings, jobs, applications, leads and the business itself", async () => {
    const { db, deleted } = fakeDb([
      [{ id: "b1", ownerId: "u1" }],          // owned()
      [], [], [],                              // no property listings, projects or ad campaigns
      [{ id: "l1" }], [{ id: "j1" }], [{ id: "ld1" }], // listings, jobs, leads
      [], [],                                  // no wall posts about them
    ]);
    await svc(db).remove("u1", "b1");
    expect(deleted).toEqual(expect.arrayContaining(["job_applications", "jobs", "lead_activities", "leads", "business_listings", "businesses"]));
    expect(deleted.at(-1)).toBe("businesses");
  });
});

describe("deleting a business that still has properties", () => {
  it("is refused until its property listings are deleted", async () => {
    const { db, deleted } = fakeDb([[{ id: "b1", ownerId: "u1" }], [{ id: "p1" }], [], []]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = new BusinessService(db as any, db as any, {} as any, {} as any, {} as any);
    await expect(svc.remove("u1", "b1")).rejects.toThrow(/still has property listings/);
    expect(deleted).toEqual([]);
  });
});

describe("editing and deleting a buyer's business requirement", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const svc = (db: unknown) => new BusinessRequirementsService(db as any, db as any, {} as any, {} as any, {} as any);
  const mine = { id: "r1", userId: "u1", fieldGroup: "product", minBudgetInr: 1000, maxBudgetInr: 5000 };

  it("only the poster can edit or delete it", async () => {
    const { db } = fakeDb([[], []]);
    await expect(svc(db).update("u2", "r1", { note: "x" })).rejects.toThrow(/could not be found/);
    await expect(svc(db).remove("u2", "r1")).rejects.toThrow(/could not be found/);
  });

  it("checks the budget against what's already saved", async () => {
    const { db } = fakeDb([[mine]]);
    await expect(svc(db).update("u1", "r1", { minBudgetInr: 9000 })).rejects.toThrow(/minimum budget is higher/);
  });

  it("changes only the fields sent, and can close or reopen", async () => {
    const { db, updated } = fakeDb([[mine]]);
    await svc(db).update("u1", "r1", { city: "Pune", status: "closed" });
    expect(updated[0].set).toMatchObject({ city: "Pune", status: "closed" });
    expect("note" in updated[0].set).toBe(false);
  });

  it("deletes it with its wall post", async () => {
    const { db, deleted } = fakeDb([[mine], [{ id: "p1" }], []]);
    await svc(db).remove("u1", "r1");
    expect(deleted).toEqual(["post_likes", "post_comments", "posts", "business_requirements"]);
  });
});

describe("deleting other things members create", () => {
  it("a job: only its poster, and its applications go with it", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (db: unknown) => new JobsService(db as any, db as any, {} as any, {} as any, {} as any);
    const other = fakeDb([[{ id: "j1", ownerId: "u1" }]]);
    await expect(mk(other.db).remove("u2", "j1")).rejects.toThrow(/only delete your own/);
    const own = fakeDb([[{ id: "j1", ownerId: "u1" }], []]);
    await mk(own.db).remove("u1", "j1");
    expect(own.deleted).toEqual(["job_applications", "saved_items", "jobs"]);
  });

  it("a lead: its owner can, an assignee can't", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (db: unknown) => new LeadsService(db as any, db as any, {} as any, {} as any);
    const assignee = fakeDb([[{ ownerId: "u1" }]]);
    await expect(mk(assignee.db).remove("u2", "ld1")).rejects.toThrow(/Only the lead's owner/);
    const owner = fakeDb([[{ ownerId: "u1" }]]);
    await mk(owner.db).remove("u1", "ld1");
    expect(owner.deleted).toEqual(["lead_activities", "leads"]);
  });

  it("a real estate listing: refused while an ad campaign promotes it", async () => {
    const cache = { invalidate: vi.fn() };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (db: unknown) => new ListingsService(db as any, db as any, cache as any, {} as any, {} as any, {} as any, {} as any);
    const promoted = fakeDb([[{ ownerId: "u1" }], [{ id: "c1" }]]);
    await expect(mk(promoted.db).remove("u1", "l1")).rejects.toThrow(/End the campaign first/);
    expect(promoted.deleted).toEqual([]);
    const free = fakeDb([[{ ownerId: "u1" }], [], []]);
    await mk(free.db).remove("u1", "l1");
    expect(free.deleted.at(-1)).toBe("listings");
    expect(cache.invalidate).toHaveBeenCalledWith("listing:l1");
  });

  it("a comment: only its writer can edit it", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (db: unknown) => new FeedService(db as any, db as any, {} as any, {} as any, {} as any);
    const other = fakeDb([[{ authorId: "u1" }]]);
    await expect(mk(other.db).editComment("u2", "p1", "c1", "edited")).rejects.toThrow(/only edit your own comments/);
    const own = fakeDb([[{ authorId: "u1" }]]);
    await expect(mk(own.db).editComment("u1", "p1", "c1", "  fixed typo ")).resolves.toEqual({ ok: true, body: "fixed typo" });
  });
});
