import { describe, it, expect, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { AccountService } from "../src/account/account.service";

describe("becoming a seller", () => {
  it("changes only the member's own active buyer account, and drops their cached profile", async () => {
    let where: any, set: any;
    const db = { update: () => ({ set: (v: unknown) => { set = v; return { where: async (w: unknown) => { where = w; } }; } }) };
    const invalidate = vi.fn(async () => {});
    const svc = new AccountService(db as never, {} as never, { invalidate } as never, {} as never);
    expect(await svc.becomeSeller("u1")).toEqual({ ok: true });
    expect(set.type).toBe("seller");
    const q = new PgDialect().sqlToQuery(where);
    expect(q.params).toEqual(["u1", "buyer", "active"]);
    expect(invalidate).toHaveBeenCalledWith("profile:u1");
  });
});
