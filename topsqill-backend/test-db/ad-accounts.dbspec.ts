import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, q, user, business, notifs } from "./helpers";
import { AdAccountsService } from "../src/ads/ad-accounts.service";
import { AudiencesService } from "../src/ads/audiences.service";
import { launchCampaign, setLive } from "../src/ads/runner";
import { forgetHome, refreshMetaAccounts, ensureAccount, advertiserOf, metaCtx } from "../src/ads/meta-accounts";
import { forgetAds, loadAds } from "../src/ads/settings";
import { setMetaRetryDelays } from "../src/ads/meta";

/** A small pretend Meta: one business, its ad accounts, and Pages that can be asked for and approved. */
const MAIN = "111111", HOUSE_PAGE = "222222", BIZ = "900000", SYS = "800000", ADMIN = "700000";
type Acc = { id: string; name: string; currency: string; funding: boolean; cap: number; spent: number; users: string[] };
let accs: Map<string, Acc>, pages: { client: Set<string>; pending: Set<string>; terms: Set<string>; subscribed: Set<string> };
let calls: { method: string; path: string; body: any }[], apiLimit: number, seq: number;
const acc = (id: string, o: Partial<Acc> = {}): Acc => ({ id, name: `acc ${id}`, currency: "INR", funding: false, cap: 0, spent: 0, users: [], ...o });
const shape = (a: Acc) => ({ id: `act_${a.id}`, name: a.name, currency: a.currency, account_status: 1, spend_cap: String(a.cap), amount_spent: String(a.spent), business: { id: BIZ }, ...(a.funding ? { funding_source: "1", funding_source_details: { display_string: "VISA" } } : {}) });

beforeEach(async () => {
  process.env.ADS_META_ADS_TOKEN = "token-for-tests";
  setMetaRetryDelays([0, 0]); forgetHome(); forgetAds();
  calls = []; apiLimit = 5; seq = 500000;
  accs = new Map([[MAIN, acc(MAIN, { funding: true, users: [SYS, ADMIN] })]]);
  pages = { client: new Set(), pending: new Set(), terms: new Set(), subscribed: new Set() };
  await q("delete from meta_ad_accounts"); await q("delete from meta_ad_pages");
  await q(`insert into app_settings (key, value) values ('ads', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ enabled: true, meta: { adAccountId: MAIN, pageId: HOUSE_PAGE, instagramUserId: "333333", crmDatasetId: "444444" } })]);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url)), path = u.pathname.replace(/^\/v[\d.]+\//, ""), method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method, path, body });
    const ok = (x: unknown) => Response.json(x), no = (message: string) => Response.json({ error: { message, code: 100 } }, { status: 400 });
    let m: RegExpExecArray | null;
    if (path === "me") return ok({ id: SYS });
    if (path === `${BIZ}/owned_ad_accounts`) return ok({ data: [...accs.values()].map(shape) });
    if (path === `${BIZ}/adaccount`) { if (apiLimit-- <= 0) return no("You have reached the ad account limit."); const id = String(++seq); accs.set(id, acc(id, { name: body.name })); return ok({ id: `act_${id}`, account_id: id }); }
    if (path === `${BIZ}/client_pages`) { if (method === "POST") { pages.pending.add(body.page_id); return ok({ access_status: "PENDING" }); } return ok({ data: [...pages.client].map((id) => ({ id })) }); }
    if (path === `${BIZ}/pending_client_pages`) return ok({ data: [...pages.pending].map((id) => ({ page: { id } })) });
    if (path === `${BIZ}/owned_pages`) return ok({ data: [{ id: HOUSE_PAGE }] });
    if (path === `${BIZ}/pages` && method === "DELETE") { pages.client.delete(u.searchParams.get("page_id")!); return ok({ success: true }); }
    if ((m = /^act_(\d+)\/assigned_users$/.exec(path))) { const a = accs.get(m[1])!; if (method === "POST") { a.users.push(body.user); return ok({ success: true }); } return ok({ data: a.users.map((id) => ({ id, tasks: ["MANAGE"] })) }); }
    if ((m = /^act_(\d+)$/.exec(path))) { const a = accs.get(m[1]); if (!a) return no("Unknown account"); if (method === "POST") { a.name = body.name; return ok({ success: true }); } return ok(shape(a)); }
    if ((m = /^act_(\d+)\//.exec(path)) && method === "POST") { if (!accs.get(m[1])?.users.includes(SYS)) return no("No access to this ad account"); return ok({ id: `x${++seq}` }); }
    if ((m = /^(\d+)\/subscribed_apps$/.exec(path))) { if (method === "POST") { pages.subscribed.add(m[1]); return ok({ success: true }); } return ok({ data: pages.subscribed.has(m[1]) ? [{ subscribed_fields: ["leadgen"] }] : [] }); }
    if (u.searchParams.get("fields") === "access_token") return ok({ access_token: `page-${path}` });
    if (/^\d+$/.test(path) && method === "GET") return ok({ id: path, name: `Page ${path}`, leadgen_tos_accepted: !pages.terms.has(path) });
    return ok({ id: `x${++seq}`, success: true, data: [] });
  });
});
afterAll(async () => { vi.unstubAllGlobals(); await pool.end(); });

const make = (n = notifs()) => ({ n, svc: new AdAccountsService({ writePool: pool }, n as never) });
async function campaign(ownerId: string, businessId: string | null) {
  const media = randomUUID(), id = randomUUID();
  await q("insert into media (id, owner_id, kind, status, object_path, mime_type, variants) values ($1,$2,'image','ready','t','image/jpeg',$3)", [media, ownerId, JSON.stringify({ full_jpeg: "https://cdn.test/a.jpg" })]);
  await q(`insert into campaigns (id, owner_id, business_id, name, budget_inr, days, status, city, platforms, media_ids, creatives, hold_paise) values ($1,$2,$3,'Smile offer',5000,10,'review','Noida','["meta"]',$4,$5,500000)`,
    [id, ownerId, businessId, JSON.stringify([media]), JSON.stringify({ headlines: ["Free check-up"], primaryTexts: ["Book today"] })]);
  return id;
}
const delivery = async (id: string) => (await q("select status, error, meta_ad_account_id as account, meta_page_id as page from campaign_deliveries where campaign_id = $1 order by created_at desc limit 1", [id]))[0];
const accountOf = async (id: string) => (await q("select * from meta_ad_accounts where advertiser_id = $1", [id]))[0];
const admin = async () => { const id = await user("Admin"); await q("update users set is_admin = true, status = 'active' where id = $1", [id]); return id; };
const facebook = (owner: string, ids: string[]) => q("insert into facebook_accounts (owner_id, page_id, page_name, secret_ref, pages) values ($1,$2,'P','ref',$3)", [owner, ids[0], JSON.stringify(ids.map((id) => ({ id, name: `Page ${id}` })))]);

describe("an ad account per business", () => {
  it("Topsqill's own business stays on the main account", async () => {
    const o = await admin(), c = await campaign(o, await business(o));
    expect((await launchCampaign(pool, c))[0]).toMatchObject({ platform: "meta", status: "live" });
    expect(await delivery(c)).toMatchObject({ account: null, page: null });
    expect(calls.some((x) => x.path === `${BIZ}/adaccount`)).toBe(false);
  });

  it("a member's business gets its own, opened to Topsqill and its admins, and can't launch until it can pay", async () => {
    await admin();
    const o = await user(), b = await business(o, "Smile Dental"), c = await campaign(o, b), { n, svc } = make();
    await svc.prepare(c);
    const a = await accountOf(b);
    expect(a).toMatchObject({ status: "ready", billing: "none", owner_id: o });
    expect(accs.get(a.ad_account_id)!.users).toEqual(expect.arrayContaining([SYS, ADMIN]));
    expect(accs.get(a.ad_account_id)!.name).toContain("Smile Dental - ads");
    expect(n.sent.some((x) => /Add a payment method/.test(String(x.title)))).toBe(true);

    expect((await launchCampaign(pool, c))[0]).toMatchObject({ status: "failed", error: expect.stringContaining("no payment method") });
    expect(calls.some((x) => x.path.endsWith("/campaigns"))).toBe(false);

    accs.get(a.ad_account_id)!.funding = true;
    expect((await launchCampaign(pool, c))[0]).toMatchObject({ status: "live" });
    expect(await delivery(c)).toMatchObject({ account: a.ad_account_id, page: HOUSE_PAGE });
    expect(calls.filter((x) => x.method === "POST" && x.path === `act_${MAIN}/campaigns`)).toHaveLength(0);
    expect(calls.filter((x) => x.path === `${BIZ}/adaccount`)).toHaveLength(1);
  });

  it("an account whose limit is used up is refused, and admins hear about it once", async () => {
    await admin();
    const o = await user(), b = await business(o), c = await campaign(o, b), { n, svc } = make();
    await svc.prepare(c);
    const a = await accountOf(b);
    Object.assign(accs.get(a.ad_account_id)!, { funding: true, cap: 1000, spent: 1000 });
    expect((await launchCampaign(pool, c))[0].error).toMatch(/out of money/);
    await refreshMetaAccounts(q, n.create as never, true); await refreshMetaAccounts(q, n.create as never, true);
    const [{ admins }] = await q<{ admins: number }>("select count(*)::int as admins from users where is_admin and status = 'active'");
    expect(admins).toBeGreaterThan(0);
    expect(n.sent.filter((x) => /out of money/.test(String(x.title)))).toHaveLength(Math.min(admins, 50));
  });

  it("two calls at once make one account", async () => {
    const o = await user(), b = await business(o), ctx = (await metaCtx(await loadAds(q)))!, a = await advertiserOf(q, { business_id: b, owner_id: o });
    await Promise.allSettled([ensureAccount(q, ctx, a), ensureAccount(q, ctx, a)]);
    expect(calls.filter((x) => x.path === `${BIZ}/adaccount`)).toHaveLength(1);
    expect((await accountOf(b)).status).toBe("ready");
  });

  it("a spare with payment is used first, so nothing is left to do", async () => {
    const boss = await admin(), o = await user(), b = await business(o), c = await campaign(o, b), { svc } = make();
    accs.set("660001", acc("660001")); accs.set("660002", acc("660002", { funding: true })); accs.set("660003", acc("660003", { currency: "USD" }));
    await svc.addSpare(boss, "660001"); await svc.addSpare(boss, "act_660002");
    await expect(svc.addSpare(boss, "660003")).rejects.toThrow(/rupees/);
    await expect(svc.addSpare(boss, MAIN)).rejects.toThrow(/main ad account/);
    expect((await launchCampaign(pool, c))[0].status).toBe("live");
    expect((await delivery(c)).account).toBe("660002");
    const list = await svc.adminList();
    expect(list.spares.map((x: any) => x.accountId)).toEqual(["660001"]);
    expect(list.businesses.find((x: any) => x.id === b)).toMatchObject({ accountId: "660002", billing: "ok" });
    await expect(svc.addSpare(boss, "660002")).rejects.toThrow(/already belongs/);
  });

  it("when Meta won't make more, an admin adds one by hand", async () => {
    apiLimit = 0;
    const boss = await admin(), o = await user(), b = await business(o, "Cafe"), c = await campaign(o, b), { n, svc } = make();
    await expect(svc.prepare(c)).rejects.toThrow(/no Meta ad account/);
    expect((await accountOf(b)).status).toBe("needs_account");
    expect(n.sent.some((x) => x.title === "Set up an ad account: Cafe")).toBe(true);
    accs.set("770001", acc("770001", { funding: true }));
    await svc.assign(boss, b, "770001");
    expect((await launchCampaign(pool, c))[0].status).toBe("live");
  });

  it("running ads keep the account they started on", async () => {
    const boss = await admin(), b = await business(boss), c = await campaign(boss, b), { svc } = make();
    await launchCampaign(pool, c);
    await svc.assign(boss, b);
    expect((await delivery(c)).account).toBeNull();
    expect((await setLive(pool, c, false)).errors).toEqual([]);
  });

  it("an audience on another account is shared with the one the campaign uses", async () => {
    const o = await user(), id = randomUUID();
    await q("insert into ad_audiences (id, owner_id, name, kind, meta_audience_id, status, ad_account_id) values ($1,$2,'A','customer_list','55','ready','123')", [id, o]);
    const ctx = { ...(await metaCtx(await loadAds(q)))!, adAccountId: "456" };
    expect(await AudiencesService.forCampaign(q, o, { include: [id] }, false, ctx)).toEqual({ include: ["55"], exclude: [] });
    expect(calls.find((x) => x.path === "55/adaccounts")?.body).toEqual({ adaccounts: ["456"] });
  });
});

describe("ads under the business's own Page", () => {
  it("asks once, goes live under the Page after approval, and never uses Topsqill's Instagram with it", async () => {
    const o = await user(), b = await business(o), c = await campaign(o, b), { n, svc } = make();
    await expect(svc.choosePage(o, c, "987654")).rejects.toThrow(/Connect Facebook first/);
    await facebook(o, ["987654", "987655"]);
    expect((await svc.choosePage(o, c, "987654")).page).toMatchObject({ status: "requested" });
    expect(calls.find((x) => x.method === "POST" && x.path === `${BIZ}/client_pages`)?.body).toEqual({ page_id: "987654", permitted_tasks: ["ADVERTISE", "ANALYZE", "MODERATE"] });

    pages.pending.delete("987654"); pages.client.add("987654");
    await refreshMetaAccounts(q, n.create as never);
    expect((await svc.page(o, c)).page).toMatchObject({ status: "ready", name: "Page 987654" });
    expect(n.sent.some((x) => x.title === "Your Page is ready for ads")).toBe(true);

    await svc.prepare(c); accs.get((await accountOf(b)).ad_account_id)!.funding = true;
    expect((await launchCampaign(pool, c))[0].status).toBe("live");
    expect((await delivery(c)).page).toBe("987654");
    expect(calls.some((x) => x.path === "987654/leadgen_forms")).toBe(true);
    const made = JSON.stringify(calls.filter((x) => /\/(ads|adcreatives)$/.test(x.path)).map((x) => x.body));
    expect(made).toContain("987654"); expect(made).not.toContain("333333"); expect(made).not.toContain(HOUSE_PAGE);
    await expect(svc.dropPage(o, c)).rejects.toThrow(/End them first/);
  });

  it("before approval, ads show under Topsqill's Page", async () => {
    const o = await user(), b = await business(o), c = await campaign(o, b), { svc } = make();
    await facebook(o, ["987660"]); await svc.choosePage(o, c, "987660");
    await svc.prepare(c); accs.get((await accountOf(b)).ad_account_id)!.funding = true;
    await launchCampaign(pool, c);
    expect((await delivery(c)).page).toBe(HOUSE_PAGE);
  });

  it("nobody can use a Page that isn't theirs", async () => {
    const a = await user(), ca = await campaign(a, await business(a)), z = await user(), cz = await campaign(z, await business(z)), { svc } = make();
    await facebook(a, ["987670"]); await svc.choosePage(a, ca, "987670");
    await expect(svc.choosePage(z, cz, "987670")).rejects.toThrow(/Connect Facebook first/);
    await facebook(z, ["987670", HOUSE_PAGE]);
    await expect(svc.choosePage(z, cz, "987670")).rejects.toThrow(/Another Topsqill member/);
    await expect(svc.choosePage(z, cz, HOUSE_PAGE)).rejects.toThrow(/Topsqill's own Page/);
    await expect(svc.choosePage(z, ca, "987670")).rejects.toThrow(/not found/i);
  });

  it("waits for the lead ads terms, and hands the Page back when removed", async () => {
    const o = await user(), c = await campaign(o, await business(o)), { svc } = make();
    pages.terms.add("987680"); pages.client.add("987680");
    await facebook(o, ["987680"]);
    expect((await svc.choosePage(o, c, "987680")).page).toMatchObject({ status: "terms", termsUrl: expect.stringContaining("987680") });
    pages.terms.clear();
    expect((await svc.recheckPage(o, c)).page!.status).toBe("ready");
    expect((await svc.dropPage(o, c)).page).toBeNull();
    expect(pages.client.has("987680")).toBe(false);
  });

  it("Topsqill's own business gets its own account when it uses another Page", async () => {
    const boss = await admin(), b = await business(boss), c = await campaign(boss, b), { svc } = make();
    await facebook(boss, ["987690"]); await svc.choosePage(boss, c, "987690");
    expect((await accountOf(b)).ad_account_id).toBeTruthy();
  });
});
