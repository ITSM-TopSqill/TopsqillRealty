import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, q, user, business, notifs } from "./helpers";
import { AdAccountsService } from "../src/ads/ad-accounts.service";
import { launchCampaign, setLive, syncCampaign } from "../src/ads/runner";
import { ensureGoogleAccount, forgetManager, googleCtx, refreshGoogleAccounts } from "../src/ads/google-accounts";
import { advertiserOf } from "../src/ads/meta-accounts";
import { forgetAds, loadAds } from "../src/ads/settings";

/** A small pretend Google Ads: a manager account and the accounts under it. */
const MAIN = "1111111111", MANAGER = "9999999999";
type Acc = { id: string; name: string; currency: string; pays: boolean; spent: number; status: string };
let accs: Map<string, Acc>, calls: { customer: string; path: string; login: string | undefined; body: any }[], basic: boolean, linked: boolean, seq: number;
const acc = (id: string, o: Partial<Acc> = {}) => { accs.set(id, { id, name: `acc ${id}`, currency: "INR", pays: false, spent: 0, status: "ENABLED", ...o }); };

beforeEach(async () => {
  process.env.ADS_GOOGLE_ADS_DEVELOPER_TOKEN = "dev"; process.env.ADS_GOOGLE_ADS_OAUTH = JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "refresh-for-tests" });
  forgetManager(); forgetAds(); accs = new Map(); calls = []; basic = true; linked = true; seq = 5000000000;
  acc(MAIN, { pays: true, spent: 100 });
  await q("delete from google_ad_accounts");
  await q(`insert into app_settings (key, value) values ('ads', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ enabled: true, google: { customerId: MAIN, apiVersion: "v24" } })]);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url), h = (init?.headers ?? {}) as Record<string, string>;
    const ok = (x: unknown) => Response.json(x), no = (message: string) => Response.json({ error: { details: [{ errors: [{ message }] }] } }, { status: 403 });
    if (u.includes("oauth2.googleapis.com")) return ok({ access_token: "t", expires_in: 3600 });
    if (u.includes("geoTargetConstants")) return ok({ geoTargetConstantSuggestions: [{ geoTargetConstant: { resourceName: "geoTargetConstants/1" } }] });
    const m = /customers\/(\d+)[:/](.+)$/.exec(u); if (!m) return ok({});
    const [, customer, path] = m, body = JSON.parse(String(init?.body ?? "{}")), login = h["login-customer-id"], sql = String(body.query ?? "");
    calls.push({ customer, path, login, body });
    if (customer !== MAIN && login !== MANAGER) return no("User doesn't have permission to access customer.");
    if (path === "createCustomerClient") {
      if (!u.includes(`customers/${MANAGER}:createCustomerClient`)) return no("bad address");
      if (!basic) return no("This method is not allowed for use with explorer access. Please apply for basic or standard access.");
      const id = String(++seq); acc(id, { name: body.customerClient.descriptiveName, currency: body.customerClient.currencyCode }); return ok({ resourceName: `customers/${id}` });
    }
    const a = accs.get(customer);
    if (path === "mutate") { a!.name = body.operation.update.descriptiveName; return ok({}); }
    if (/FROM customer_manager_link/.test(sql)) return ok({ results: linked ? [{ customerManagerLink: { managerCustomer: `customers/${MANAGER}`, status: "ACTIVE" } }] : [] });
    if (/FROM customer_client/.test(sql)) return ok({ results: [...accs.values()].map((x) => ({ customerClient: { id: x.id, descriptiveName: x.name, currencyCode: x.currency, status: x.status, manager: false } })) });
    if (/FROM customer$/.test(sql)) return ok({ results: [{ customer: { status: a!.status }, metrics: { costMicros: String(a!.spent * 1e6) } }] });
    if (/FROM billing_setup/.test(sql)) return ok({ results: a!.pays ? [{ billingSetup: { status: "APPROVED" } }] : [] });
    if (/FROM campaign WHERE/.test(sql)) return ok({ results: sql.includes("segments") ? [] : [{ metrics: { costMicros: "5000000", clicks: "3", impressions: "40" } }] });
    if (path === "googleAds:mutate") return ok({ mutateOperationResponses: [{ campaignBudgetResult: { resourceName: `customers/${customer}/campaignBudgets/7` } }, { campaignResult: { resourceName: `customers/${customer}/campaigns/8` } }] });
    return ok({});
  });
});
afterAll(async () => { vi.unstubAllGlobals(); await pool.end(); });

const make = (n = notifs()) => ({ n, svc: new AdAccountsService({ writePool: pool }, n as never) });
async function campaign(ownerId: string, businessId: string | null) {
  const media = randomUUID(), id = randomUUID();
  await q("insert into media (id, owner_id, kind, status, object_path, mime_type, variants) values ($1,$2,'image','ready','t','image/jpeg',$3)", [media, ownerId, JSON.stringify({ full_jpeg: "https://cdn.test/a.jpg" })]);
  await q(`insert into campaigns (id, owner_id, business_id, name, budget_inr, days, status, city, platforms, media_ids, creatives, hold_paise) values ($1,$2,$3,'Smile offer',5000,10,'review','Noida','["google"]',$4,$5,500000)`,
    [id, ownerId, businessId, JSON.stringify([media]), JSON.stringify({ headlines: ["Free check-up", "Book Today", "Dentist in Noida"], primaryTexts: ["Book today", "Open all week"] })]);
  return id;
}
const accountOf = async (id: string) => (await q("select * from google_ad_accounts where advertiser_id = $1", [id]))[0];
const admin = async () => { const id = await user("Admin"); await q("update users set is_admin = true, status = 'active' where id = $1", [id]); return id; };
const ads = (customer: string) => calls.filter((x) => x.customer === customer && x.path === "googleAds:mutate");

describe("a Google Ads account per business", () => {
  it("Topsqill's own business stays on the main account", async () => {
    const o = await admin(), c = await campaign(o, await business(o));
    expect((await launchCampaign(pool, c))[0]).toMatchObject({ platform: "google", status: "live" });
    expect(ads(MAIN).length).toBeGreaterThan(0);
  });

  it("a member's business gets its own, waits for payment, then everything runs there and never on Topsqill's", async () => {
    await admin();
    const o = await user(), b = await business(o, "Smile Dental"), c = await campaign(o, b), { n, svc } = make();
    await svc.prepare(c);
    const a = await accountOf(b);
    expect(a).toMatchObject({ status: "ready", billing: "none", owner_id: o });
    expect(accs.get(a.customer_id)).toMatchObject({ currency: "INR", name: expect.stringContaining("Smile Dental - ads") });
    expect(n.sent.some((x) => x.title === "Add Google payment: Smile Dental - ads")).toBe(true);
    expect((await launchCampaign(pool, c))[0]).toMatchObject({ status: "failed", error: expect.stringContaining("no payment") });

    accs.get(a.customer_id)!.pays = true;
    expect((await launchCampaign(pool, c))[0]).toMatchObject({ status: "live" });
    await q("update campaigns set status = 'active', ends_at = now() + interval '9 days' where id = $1", [c]);
    expect((await setLive(pool, c, false)).errors).toEqual([]);
    await syncCampaign(pool, c);
    expect(Number((await q("select spend_paise from campaign_deliveries where campaign_id = $1 and external_campaign_id is not null", [c]))[0].spend_paise)).toBe(500);
    expect(ads(MAIN)).toHaveLength(0);
    expect(ads(a.customer_id).every((x) => x.login === MANAGER)).toBe(true);
    expect(calls.filter((x) => x.path === "createCustomerClient")).toHaveLength(1);
  });

  it("without Google's Basic access it never falls back to Topsqill's account, and a spare fixes it by itself", async () => {
    basic = false;
    const boss = await admin(), o = await user(), b = await business(o, "Cafe"), c = await campaign(o, b), { n, svc } = make();
    await expect(svc.prepare(c)).rejects.toThrow(/Basic access/);
    expect((await accountOf(b)).status).toBe("needs_account");
    expect(n.sent.some((x) => x.title === "Set up a Google Ads account: Cafe")).toBe(true);
    expect((await launchCampaign(pool, c))[0].status).toBe("failed");
    expect(ads(MAIN)).toHaveLength(0);

    acc("2222222222", { pays: true });
    await svc.addSpare(boss, "222-222-2222", "google");
    await refreshGoogleAccounts(q, n.create as never);
    expect(await accountOf(b)).toMatchObject({ customer_id: "2222222222", status: "ready", billing: "ok" });
    expect((await launchCampaign(pool, c))[0].status).toBe("live");
  });

  it("checks accounts made by hand", async () => {
    const boss = await admin(), o = await user(), b = await business(o), { svc } = make();
    acc("3333333331", { currency: "USD" }); acc("3333333332", { spent: 50 }); acc("3333333333");
    await expect(svc.addSpare(boss, "3333333331", "google")).rejects.toThrow(/rupees/);
    await expect(svc.addSpare(boss, "3333333332", "google")).rejects.toThrow(/already run ads/);
    await expect(svc.addSpare(boss, MAIN, "google")).rejects.toThrow(/main Google Ads/);
    await expect(svc.addSpare(boss, "3333333339", "google")).rejects.toThrow(/isn't in Topsqill's/);
    expect((await svc.adminList()).google.unused.map((x: any) => x.accountId)).toEqual(["3333333333"]);
    const list = await svc.assign(boss, b, "3333333333", "google");
    expect(list.businesses.find((x: any) => x.id === b)).toMatchObject({ googleId: "3333333333", accountId: null });
    await expect(svc.assign(boss, await business(o), "3333333333", "google")).rejects.toThrow(/already belongs/);
  });

  it("two calls at once make one account", async () => {
    const o = await user(), b = await business(o), ctx = (await googleCtx(await loadAds(q)))!, a = await advertiserOf(q, { business_id: b, owner_id: o });
    await Promise.allSettled([ensureGoogleAccount(q, ctx, a), ensureGoogleAccount(q, ctx, a)]);
    expect(calls.filter((x) => x.path === "createCustomerClient")).toHaveLength(1);
  });

  it("says so when there's no manager account", async () => {
    linked = false;
    const o = await user(), c = await campaign(o, await business(o)), { svc } = make();
    expect((await launchCampaign(pool, c))[0].error).toMatch(/isn't linked to a manager account/);
    expect((await svc.adminList()).google.problem).toMatch(/manager account/);
  });
});
