import { randomUUID } from "node:crypto";
import type { Q } from "./db";
import { loadAds, type AdsSettings } from "./settings";
import { adsSecret } from "./secrets";
import {
  metaHome, metaAccountState, metaOwnedAccounts, metaCreateAccount, metaRenameAccount, metaStaffAccount, metaRequestPage, metaPageAccess, metaStaffPage,
  metaReleasePage, metaRead, metaSubscribePageLeads, metaPageLeadsSubscribed, type MetaCtx, type MetaBilling,
} from "./meta";

/**
 * Meta wants each advertiser kept in its own ad account (Developer Policy 10.5). So every business that
 * advertises gets one inside Topsqill's Meta business: Topsqill owns it and pays, the member never sees it.
 * An account comes from the spares an admin set up in advance (payment already added), else it's created
 * through the API, which Meta allows only a few times; after that an admin adds one by hand.
 * Topsqill's own businesses keep using Topsqill's main account unless given their own.
 *
 * Ads run under the business's own Facebook Page once its admin approves Topsqill, else under Topsqill's.
 */
type Row = Record<string, any>;
export type Notify = (n: { userId: string; title: string; body?: string; targetType: string; targetId: string }) => Promise<unknown>;
export type Advertiser = { id: string; ownerId: string; name: string; house: boolean };

export const billingUrl = (accountId: string) => `https://business.facebook.com/billing_hub/accounts/details?asset_id=${accountId}`;
export const termsUrl = (pageId: string) => `https://www.facebook.com/ads/leadgen/tos?page_id=${pageId}`;
const msg = (e: unknown) => ((e as Error)?.message ?? String(e)).slice(0, 300);
const MINUTE = 60_000;

/** Topsqill's own Meta setup: main ad account and Page. */
export async function metaCtx(s: AdsSettings): Promise<MetaCtx | null> {
  const token = await adsSecret("meta-ads-token");
  if (!token || !s.meta.adAccountId || !s.meta.pageId) return null;
  return { token, version: s.meta.apiVersion, adAccountId: s.meta.adAccountId, pageId: s.meta.pageId, instagramUserId: s.meta.instagramUserId || undefined, housing: s.meta.housingCategory, testLaunch: s.meta.testLaunch, crmDatasetId: s.meta.crmDatasetId || undefined };
}

/** The same setup pointed at another account and Page. The Instagram account and CRM dataset belong to Topsqill's own, so they don't follow. */
export function pointAt(base: MetaCtx, accountId?: string | null, pageId?: string | null): MetaCtx {
  if (!accountId || accountId === base.adAccountId) return base;
  const ownPage = !!pageId && pageId !== base.pageId;
  return { ...base, adAccountId: accountId, pageId: ownPage ? pageId! : base.pageId, instagramUserId: ownPage ? undefined : base.instagramUserId, crmDatasetId: undefined };
}
/** For an ad that's already made: always the account and Page it was made with, whatever has changed since. */
export async function deliveryCtx(s: AdsSettings, d: Row): Promise<MetaCtx | null> {
  const base = await metaCtx(s);
  return base && pointAt(base, d.meta_ad_account_id, d.meta_page_id);
}

let homeCache: { key: string; at: number; home: { businessId: string; systemUserId: string } } | null = null;
export function forgetHome() { homeCache = null; }
async function home(ctx: MetaCtx) {
  const key = `${ctx.adAccountId}:${ctx.token.slice(-8)}`;
  if (homeCache?.key === key && Date.now() - homeCache.at < 60 * MINUTE) return homeCache.home;
  const h = await metaHome(ctx);
  homeCache = { key, at: Date.now(), home: h };
  return h;
}

/** Who a campaign advertises: its business, or the member when it has none. */
export async function advertiserOf(q: Q, c: { business_id?: string | null; owner_id: string }): Promise<Advertiser> {
  const [u] = await q("select name, is_admin from users where id = $1", [c.owner_id]);
  const [b] = c.business_id ? await q("select id, name from businesses where id = $1", [c.business_id]) : [];
  return { id: b?.id ?? c.owner_id, ownerId: c.owner_id, name: String(b?.name ?? u?.name ?? "Advertiser"), house: !!u?.is_admin };
}
export const accountRow = async (q: Q, advertiserId: string) => (await q("select * from meta_ad_accounts where advertiser_id = $1", [advertiserId]))[0] as Row | undefined;
export const pageRow = async (q: Q, advertiserId: string) => (await q("select * from meta_ad_pages where advertiser_id = $1", [advertiserId]))[0] as Row | undefined;
/** Topsqill's own business, not given an account of its own: it uses the main one. */
export const usesMain = async (q: Q, a: Advertiser) => a.house && !(await accountRow(q, a.id));

export async function tellAdmins(q: Q, notify: Notify | undefined, title: string, body: string) {
  if (!notify) return;
  for (const u of await q("select id from users where is_admin and status = 'active' limit 50")) {
    await notify({ userId: u.id, title, body: body.slice(0, 500), targetType: "admin-ad-accounts", targetId: "accounts" }).catch(() => null);
  }
}

/** Reads whether an account can pay, and tells admins once when it can't. */
export async function checkBilling(q: Q, ctx: MetaCtx, row: Row, notify?: Notify): Promise<MetaBilling> {
  const st = await metaAccountState(ctx, row.ad_account_id);
  await q("update meta_ad_accounts set billing = $2, billing_checked_at = now(), updated_at = now() where id = $1", [row.id, st.billing]);
  if (row.advertiser_id && st.billing !== "ok" && row.billing !== st.billing) {
    if (st.billing === "none") await tellAdmins(q, notify, `Add a payment method: ${row.name}`, "Its new Meta ad account needs one before ads can run. Admin → Ad accounts → Add payment.");
    else if (st.billing === "empty") await tellAdmins(q, notify, `Meta ad account is out of money: ${row.name}`, "Its ads can't show until you add money or raise the spending limit. Admin → Ad accounts.");
  }
  return st.billing;
}

/** The advertiser's own ad account, set up now if it has none. Safe to call twice at once: only one call does the work. */
export async function ensureAccount(q: Q, ctx: MetaCtx, a: Advertiser, notify?: Notify): Promise<Row> {
  const cur = await accountRow(q, a.id);
  if (cur?.ad_account_id) return cur;
  const name = `${a.name} - ads`.slice(0, 100);
  const [claim] = await q(`insert into meta_ad_accounts (id, advertiser_id, owner_id, name, status) values ($1,$2,$3,$4,'creating')
      on conflict (advertiser_id) do update set status = 'creating', updated_at = now()
        where meta_ad_accounts.ad_account_id is null and (meta_ad_accounts.status <> 'creating' or meta_ad_accounts.updated_at < now() - interval '3 minutes')
      returning *`, [randomUUID(), a.id, a.ownerId, name]);
  if (!claim) throw new Error("Its Meta ad account is being set up. Try again in a minute.");
  // Only so many characters of the id: enough to find an account again if the answer was lost halfway.
  const tag = `tsq-${a.id.replace(/-/g, "").slice(-10)}`;
  try {
    const h = await home(ctx);
    const [spare] = await q(`with s as (delete from meta_ad_accounts where id = (select id from meta_ad_accounts where advertiser_id is null and ad_account_id is not null
                                 order by (billing = 'ok') desc, created_at limit 1 for update skip locked) returning ad_account_id, billing)
      update meta_ad_accounts m set ad_account_id = s.ad_account_id, billing = s.billing, status = 'ready', error = null, updated_at = now() from s where m.id = $1 returning m.*`, [claim.id]);
    let row = spare;
    if (!row) {
      const made = (await metaOwnedAccounts(ctx, h.businessId)).find((x) => x.name.includes(tag));
      const id = made?.id ?? await metaCreateAccount(ctx, h.businessId, `${name.slice(0, 80)} ${tag}`);
      // Saved before anything else can fail, so a retry never makes a second one.
      [row] = await q("update meta_ad_accounts set ad_account_id = $2, status = 'ready', error = null, updated_at = now() where id = $1 returning *", [claim.id, id]);
    }
    await metaStaffAccount(ctx, h, row.ad_account_id);
    await metaRenameAccount(ctx, row.ad_account_id, `${name.slice(0, 80)} ${tag}`).catch(() => null);
    row.billing = "unknown";
    await checkBilling(q, ctx, row, notify).catch(() => null);
    return (await accountRow(q, a.id))!;
  } catch (e) {
    await q("update meta_ad_accounts set status = case when ad_account_id is null then 'needs_account' else status end, error = $2, updated_at = now() where id = $1", [claim.id, msg(e)]);
    if (claim.error !== msg(e)) await tellAdmins(q, notify, `Set up an ad account: ${a.name}`, `Topsqill couldn't create one automatically (${msg(e)}). Add one by hand in Admin → Ad accounts.`);
    throw new Error(`${a.name} has no Meta ad account yet: ${msg(e)} Add one in Admin → Ad accounts.`);
  }
}

/** The account and Page a new campaign launches with. Refuses when the account can't pay: Meta would take the ads and never show them. */
export async function launchTarget(q: Q, base: MetaCtx, c: { business_id?: string | null; owner_id: string }, notify?: Notify): Promise<MetaCtx> {
  const a = await advertiserOf(q, c);
  let ctx = base;
  if (!(await usesMain(q, a))) {
    const acc = await ensureAccount(q, base, a, notify);
    const page = await pageRow(q, a.id);
    // The account may have been made while Meta was slow: make sure Topsqill can really use it.
    if (acc.error) { await metaStaffAccount(base, await home(base), acc.ad_account_id); await q("update meta_ad_accounts set error = null where id = $1", [acc.id]); }
    ctx = pointAt(base, acc.ad_account_id, page?.status === "ready" ? page.page_id : null);
  }
  if (!base.testLaunch) {
    const st = await metaAccountState(ctx, ctx.adAccountId).catch(() => null);
    const who = ctx === base ? "Topsqill's main ad account" : `${a.name}'s ad account`;
    if (st && !st.active) throw new Error(`${who} isn't active on Meta. Open it in Meta Business settings.`);
    if (st?.billing === "none") throw new Error(`${who} has no payment method. Add one in Admin → Ad accounts, then approve again.`);
    if (st?.billing === "empty") throw new Error(`${who} is out of money. Add money or raise its spending limit in Admin → Ad accounts, then approve again.`);
  }
  return ctx;
}

// ---- The advertiser's own Page ----------------------------------------------------------------

/**
 * Asks to advertise for a Page. `trusted` = an admin set it by hand; otherwise the member must have signed
 * in with Facebook and manage that Page, so nobody can run ads under a Page that isn't theirs.
 */
export async function requestPage(q: Q, ctx: MetaCtx, a: Advertiser, pageId: string, trusted: boolean, notify?: Notify) {
  if (!/^\d{5,25}$/.test(pageId)) throw new Error("That isn't a Facebook Page ID. It's a number, shown under About → Page transparency.");
  const [fb] = await q("select page_id, page_name, pages from facebook_accounts where owner_id = $1", [a.ownerId]);
  const mine = [...((fb?.pages ?? []) as { id: string; name: string }[]), ...(fb ? [{ id: fb.page_id, name: fb.page_name }] : [])].find((p) => p.id === pageId);
  if (!trusted && !mine) throw new Error("Connect Facebook first, with the account that manages this Page.");
  if (pageId === ctx.pageId && !a.house) throw new Error("That's Topsqill's own Page.");
  const [other] = await q("select 1 from meta_ad_pages where page_id = $1 and owner_id <> $2 and status <> 'declined' limit 1", [pageId, a.ownerId]);
  if (other) throw new Error("Another Topsqill member already uses this Page for ads. Contact support if it's yours.");
  const h = await home(ctx);
  const access = await metaPageAccess(ctx, h.businessId, pageId);
  if (access === "none") await metaRequestPage(ctx, h.businessId, pageId);
  await q(`insert into meta_ad_pages (advertiser_id, owner_id, page_id, page_name, status) values ($1,$2,$3,$4,'requested')
           on conflict (advertiser_id) do update set owner_id = excluded.owner_id, page_id = excluded.page_id, page_name = excluded.page_name, status = 'requested', error = null, requested_at = now(), checked_at = null, updated_at = now()`,
    [a.id, a.ownerId, pageId, mine?.name ?? null]);
  return checkPage(q, ctx, (await pageRow(q, a.id))!, notify);
}

/** Looks whether the Page's admin has approved yet, and finishes the setup the moment they have. */
export async function checkPage(q: Q, ctx: MetaCtx, row: Row, notify?: Notify): Promise<Row> {
  let status = row.status as string, error: string | null = null, name = row.page_name as string | null;
  try {
    const h = await home(ctx);
    const access = await metaPageAccess(ctx, h.businessId, row.page_id);
    if (access === "pending") status = "requested";
    else if (access === "none") status = Date.now() - new Date(row.requested_at).getTime() < 10 * MINUTE && row.status === "requested" ? "requested" : "declined";
    else {
      await metaStaffPage(ctx, h, row.page_id);
      const on: MetaCtx = { ...ctx, pageId: row.page_id };
      // Without this, people's forms would never reach the member, so the Page isn't used until it works.
      await metaSubscribePageLeads(on);
      if (!(await metaPageLeadsSubscribed(on))) throw new Error("Meta isn't sending this Page's leads to Topsqill yet.");
      const p = await metaRead<{ name?: string; leadgen_tos_accepted?: boolean }>(ctx, row.page_id, "name,leadgen_tos_accepted");
      name = p.name ?? name;
      status = p.leadgen_tos_accepted === false ? "terms" : "ready";
    }
  } catch (e) { error = msg(e); if (row.status !== "requested") status = "problem"; }
  const [next] = await q("update meta_ad_pages set status = $2, error = $3, page_name = $4, checked_at = now(), updated_at = now() where advertiser_id = $1 and page_id = $5 returning *",
    [row.advertiser_id, status, error, name?.slice(0, 120) ?? null, row.page_id]);
  if (notify && next && status !== row.status) {
    const page = name ?? "your Page";
    const text: Record<string, [string, string]> = {
      ready: ["Your Page is ready for ads", `New Facebook ads for your business will show as ${page}.`],
      terms: ["One more step for your Page", `Accept Facebook's lead ads terms for ${page}, so ads can use it. The link is on your campaign's page.`],
      declined: ["Your Page wasn't approved for ads", `Topsqill can't advertise as ${page}. Ads run under Topsqill's Page until you ask again.`],
    };
    const t = text[status];
    if (t) await notify({ userId: row.owner_id, title: t[0], body: t[1], targetType: "campaigns", targetId: row.advertiser_id }).catch(() => null);
  }
  return next ?? row;
}

/** Stops using the member's Page for new ads and hands Meta's access back. Running ads must end first. */
export async function removePage(q: Q, ctx: MetaCtx, advertiserId: string) {
  const row = await pageRow(q, advertiserId);
  if (!row) return;
  const [used] = await q(`select 1 from campaign_deliveries d join campaigns c on c.id = d.campaign_id
     where d.meta_page_id = $1 and d.status in ('live','paused') and c.status in ('active','paused') limit 1`, [row.page_id]);
  if (used) throw new Error("Ads are running under this Page. End them first, then remove it.");
  await q("delete from meta_ad_pages where advertiser_id = $1", [advertiserId]);
  const [still] = await q("select 1 from meta_ad_pages where page_id = $1 limit 1", [row.page_id]);
  if (still) return;
  const h = await home(ctx);
  // Only a client's Page is ever handed back; Topsqill's own Pages stay.
  if ((await metaPageAccess(ctx, h.businessId, row.page_id)) === "client") await metaReleasePage(ctx, h.businessId, row.page_id);
}

// ---- Admin ------------------------------------------------------------------------------------

/** An account an admin made by hand: checked, opened to Topsqill, and kept as a spare or given to one advertiser. */
export async function adoptAccount(q: Q, ctx: MetaCtx, accountId: string, a?: Advertiser, notify?: Notify) {
  const id = accountId.replace(/\D/g, "");
  if (!id) throw new Error("Enter the ad account's number.");
  if (id === ctx.adAccountId) throw new Error("That's Topsqill's main ad account.");
  const h = await home(ctx);
  const st = (await metaOwnedAccounts(ctx, h.businessId)).find((x) => x.id === id);
  if (!st) throw new Error("That ad account isn't in Topsqill's Meta business.");
  if (st.currency !== "INR") throw new Error(`That ad account is in ${st.currency}. It must be in rupees (INR).`);
  const [has] = await q("select * from meta_ad_accounts where ad_account_id = $1", [id]);
  if (has?.advertiser_id && has.advertiser_id !== a?.id) throw new Error(`That ad account already belongs to ${has.name}.`);
  await metaStaffAccount(ctx, h, id);
  if (!a) {
    if (!has) await q("insert into meta_ad_accounts (id, ad_account_id, name, status, billing, billing_checked_at) values ($1,$2,$3,'ready',$4,now())", [randomUUID(), id, st.name.slice(0, 120), st.billing]);
    return;
  }
  const cur = await accountRow(q, a.id);
  if (cur?.ad_account_id && cur.ad_account_id !== id) throw new Error(`${a.name} already has an ad account.`);
  if (has && !has.advertiser_id) await q("delete from meta_ad_accounts where id = $1", [has.id]);
  await q(`insert into meta_ad_accounts (id, ad_account_id, advertiser_id, owner_id, name, status) values ($1,$2,$3,$4,$5,'ready')
           on conflict (advertiser_id) do update set ad_account_id = excluded.ad_account_id, name = excluded.name, status = 'ready', error = null, updated_at = now()`,
    [randomUUID(), id, a.id, a.ownerId, `${a.name} - ads`.slice(0, 100)]);
  await checkBilling(q, ctx, (await accountRow(q, a.id))!, notify);
}

/** The worker's regular look: Pages waiting for approval, and accounts that can't pay (healthy ones hourly). */
export async function refreshMetaAccounts(q: Q, notify?: Notify, everything = false) {
  const ctx = await metaCtx(await loadAds(q));
  if (!ctx) return;
  for (const p of await q(`select * from meta_ad_pages where $1 or status in ('requested','terms','problem') or checked_at < now() - interval '1 day' limit 100`, [everything])) {
    await checkPage(q, ctx, p, notify).catch(() => null);
  }
  for (const r of await q(`select * from meta_ad_accounts where ad_account_id is not null and ($1 or billing <> 'ok' or billing_checked_at is null or billing_checked_at < now() - interval '1 hour') limit 200`, [everything])) {
    await checkBilling(q, ctx, r, notify).catch(() => null);
  }
}
