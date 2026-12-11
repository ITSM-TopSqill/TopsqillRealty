import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, q, user, wallet, notifs } from "./helpers";
import { ledger, InsufficientFunds } from "../src/ads/ledger";
import { inTx } from "../src/ads/db";
import { endCampaign } from "../src/ads/runner";
import { AdsService } from "../src/ads/ads.service";

afterAll(() => pool.end());

const ads = (n = notifs()) => new AdsService({ writePool: pool }, n as never, null as never, null as never);

async function campaign(ownerId: string, o: { status?: string; holdPaise?: number; chargedPaise?: number } = {}) {
  const id = randomUUID();
  await q("insert into campaigns (id, owner_id, name, budget_inr, status, hold_paise, charged_paise) values ($1,$2,'Test campaign',5000,$3,$4,$5)",
    [id, ownerId, o.status ?? "draft", o.holdPaise ?? 0, o.chargedPaise ?? 0]);
  return id;
}
async function payment(ownerId: string, paise: number) {
  const orderId = `order_${randomUUID().slice(0, 12)}`;
  await q("insert into payments (id, owner_id, provider, order_id, amount_paise, gst_paise, total_paise, status) values ($1,$2,'razorpay',$3,$4,0,$4,'created')",
    [randomUUID(), ownerId, orderId, paise]);
  return orderId;
}

describe("wallet ledger (real database)", () => {
  it("a credit with the same reference lands once, however often it's retried", async () => {
    const u = await user();
    expect(await inTx(pool, (t) => ledger.credit(t, u, 100_000, "pay:A"))).toBe(true);
    expect(await inTx(pool, (t) => ledger.credit(t, u, 100_000, "pay:A"))).toBe(false);
    expect(await wallet(u)).toEqual({ balance: 100_000, held: 0 });
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from wallet_txns where owner_id = $1", [u]);
    expect(n).toBe(1);
  });

  it("setting aside more than the balance fails and changes nothing", async () => {
    const u = await user();
    await inTx(pool, (t) => ledger.credit(t, u, 50_000, "pay:B"));
    await expect(inTx(pool, (t) => ledger.hold(t, u, randomUUID(), 60_000, "hold:B"))).rejects.toBeInstanceOf(InsufficientFunds);
    expect(await wallet(u)).toEqual({ balance: 50_000, held: 0 });
  });

  it("two campaigns set aside at the same moment can't spend the same money twice", async () => {
    const u = await user();
    await inTx(pool, (t) => ledger.credit(t, u, 1_000_000, "pay:C"));
    const tries = await Promise.allSettled([1, 2, 3].map((i) => inTx(pool, (t) => ledger.hold(t, u, randomUUID(), 600_000, `hold:C${i}`))));
    expect(tries.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await wallet(u)).toEqual({ balance: 400_000, held: 600_000 });
  });

  it("spend comes out of the set-aside money first, then the balance, and only once per reference", async () => {
    const u = await user(); const c = randomUUID();
    await inTx(pool, (t) => ledger.credit(t, u, 100_000, "pay:D"));
    await inTx(pool, (t) => ledger.hold(t, u, c, 30_000, "hold:D"));
    expect(await inTx(pool, (t) => ledger.spend(t, u, c, 40_000, 30_000, "spend:D1", "spend"))).toBe(40_000);
    expect(await inTx(pool, (t) => ledger.spend(t, u, c, 40_000, 30_000, "spend:D1", "spend"))).toBe(0);
    expect(await wallet(u)).toEqual({ balance: 60_000, held: 0 });
  });
});

describe("payments (real database)", () => {
  it("a payment confirmed by the page and by Razorpay's webhook at once credits the wallet once, with one invoice", async () => {
    const u = await user();
    const orderId = await payment(u, 250_000);
    const svc = ads() as unknown as { markPaid: (o: string, p: string | null) => Promise<{ balancePaise: number }> };
    await Promise.allSettled([svc.markPaid(orderId, "pay_1"), svc.markPaid(orderId, "pay_1"), svc.markPaid(orderId, null)]);
    expect(await wallet(u)).toEqual({ balance: 250_000, held: 0 });
    const [p] = await q<{ status: string; invoice_no: string }>("select status, invoice_no from payments where order_id = $1", [orderId]);
    expect(p.status).toBe("paid");
    expect(p.invoice_no).toMatch(/^TSQ\/\d{4}-\d{2}\/\d{6}$/);
  });

  it("every paid top-up gets its own invoice number", async () => {
    const u = await user();
    const svc = ads() as unknown as { markPaid: (o: string, p: string | null) => Promise<unknown> };
    const orders = await Promise.all([1, 2, 3].map(() => payment(u, 10_000)));
    await Promise.all(orders.map((o) => svc.markPaid(o, null)));
    const rows = await q<{ invoice_no: string }>("select invoice_no from payments where owner_id = $1", [u]);
    expect(new Set(rows.map((r) => r.invoice_no)).size).toBe(3);
    expect(await wallet(u)).toEqual({ balance: 30_000, held: 0 });
  });
});

describe("campaign money (real database)", () => {
  it("a rejected campaign gets its set-aside money back and needs a note", async () => {
    const u = await user(); const admin = await user("Admin");
    await inTx(pool, (t) => ledger.credit(t, u, 600_000, "pay:E"));
    const c = await campaign(u, { status: "review", holdPaise: 500_000 });
    await inTx(pool, (t) => ledger.hold(t, u, c, 500_000, "hold:E"));
    const n = notifs();
    await expect(ads(n).decide(admin, c, "reject")).rejects.toThrow(/note/);
    await ads(n).decide(admin, c, "reject", "Use a real photo of the project.");
    expect(await wallet(u)).toEqual({ balance: 600_000, held: 0 });
    const [row] = await q<{ status: string; hold_paise: string }>("select status, hold_paise from campaigns where id = $1", [c]);
    expect(row).toMatchObject({ status: "rejected", hold_paise: "0" });
    expect(n.sent.some((x) => String(x.title).includes("not approved"))).toBe(true);
  });

  it("a campaign taken back before review returns its money", async () => {
    const u = await user();
    await inTx(pool, (t) => ledger.credit(t, u, 200_000, "pay:F"));
    const c = await campaign(u, { status: "review", holdPaise: 150_000 });
    await inTx(pool, (t) => ledger.hold(t, u, c, 150_000, "hold:F"));
    await ads().withdraw(u, c).catch(() => null);   // adsInfo afterwards needs more setup; the money is what's checked
    expect(await wallet(u)).toEqual({ balance: 200_000, held: 0 });
    const [row] = await q<{ status: string }>("select status from campaigns where id = $1", [c]);
    expect(row.status).toBe("draft");
  });

  it("ending a campaign returns what wasn't spent, once", async () => {
    const u = await user();
    await inTx(pool, (t) => ledger.credit(t, u, 700_000, "pay:G"));
    const c = await campaign(u, { status: "active", holdPaise: 700_000 });
    await inTx(pool, (t) => ledger.hold(t, u, c, 700_000, "hold:G"));
    await inTx(pool, (t) => ledger.spend(t, u, c, 21_000, 700_000, "spend:G", "spend"));
    await q("update campaigns set charged_paise = 21000 where id = $1", [c]);
    const [a, b] = await Promise.all([endCampaign(pool, c, "Ended by you"), endCampaign(pool, c, "Ended by you")]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await wallet(u)).toEqual({ balance: 679_000, held: 0 });
    const [row] = await q<{ status: string; end_reason: string }>("select status, end_reason from campaigns where id = $1", [c]);
    expect(row).toMatchObject({ status: "completed", end_reason: "Ended by you" });
  });
});
