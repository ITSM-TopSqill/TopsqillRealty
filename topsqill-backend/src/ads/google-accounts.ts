import { randomUUID } from "node:crypto";
import type { Q } from "./db";
import { loadAds, type AdsSettings } from "./settings";
import { adsSecret } from "./secrets";
import { advertiserOf, tellAdmins, type Advertiser, type Notify } from "./meta-accounts";
import { googleManagerOf, googleClients, googleClientState, googleCreateClient, googleRenameClient, type GoogleCtx, type GoogleBilling } from "./google";

/**
 * Google wants a separate account for each end-advertiser (third-party policy). So every business that runs
 * Google Search or YouTube ads gets one under Topsqill's Google Ads manager account: Topsqill runs it and pays,
 * the member never sees it. It comes from the spares set up in advance, else it's created through the API (Google
 * allows that only once Topsqill's access level is Basic or higher); failing both, an admin adds one by hand.
 * Topsqill's own businesses keep using Topsqill's main account unless given their own.
 */
type Row = Record<string, any>;
const msg = (e: unknown) => ((e as Error)?.message ?? String(e)).slice(0, 300);

/** Google Ads opens on the manager's list; there's no documented link straight to one account's billing. */
export const GOOGLE_ACCOUNTS_URL = "https://ads.google.com/aw/accounts";

/** Topsqill's own Google Ads account. */
export async function googleCtx(s: AdsSettings): Promise<GoogleCtx | null> {
  const [dev, oauthRaw] = await Promise.all([adsSecret("google-ads-developer-token"), adsSecret("google-ads-oauth")]);
  if (!dev || !oauthRaw || !s.google.customerId) return null;
  try {
    const oauth = JSON.parse(oauthRaw);
    if (!oauth.client_id || !oauth.client_secret || !oauth.refresh_token) return null;
    return { version: s.google.apiVersion, customerId: s.google.customerId, loginCustomerId: s.google.loginCustomerId || undefined, developerToken: dev, oauth };
  } catch { return null; }
}

let managerCache: { key: string; at: number; id: string } | null = null;
export function forgetManager() { managerCache = null; }
/** The manager account above Topsqill's own: the one named in the settings, else the one Google says it's linked to. */
export async function managerOf(ctx: GoogleCtx): Promise<string> {
  if (ctx.loginCustomerId && ctx.loginCustomerId !== ctx.customerId) return ctx.loginCustomerId;
  if (managerCache?.key === ctx.customerId && Date.now() - managerCache.at < 3_600_000) return managerCache.id;
  const id = await googleManagerOf(ctx);
  if (!id) throw new Error("Topsqill's Google Ads account isn't linked to a manager account yet.");
  managerCache = { key: ctx.customerId, at: Date.now(), id };
  return id;
}
const at = (ctx: GoogleCtx, customerId: string, manager: string): GoogleCtx => ({ ...ctx, customerId, loginCustomerId: manager });

/** For an ad that's already made: the account it was made in, which its own Google name carries. */
export async function googleDeliveryCtx(s: AdsSettings, d: Row): Promise<GoogleCtx | null> {
  const base = await googleCtx(s);
  const made = /^customers\/(\d+)\//.exec(String(d.external_campaign_id ?? ""))?.[1];
  if (!base || !made || made === base.customerId) return base;
  return at(base, made, await managerOf(base));
}

export const googleAccountRow = async (q: Q, advertiserId: string) => (await q("select * from google_ad_accounts where advertiser_id = $1", [advertiserId]))[0] as Row | undefined;
/** Topsqill's own business, not given an account of its own: it uses the main one. */
export const usesMainGoogle = async (q: Q, a: Advertiser) => a.house && !(await googleAccountRow(q, a.id));

/** Reads whether an account can pay, and tells admins once when it can't. */
export async function checkGoogleBilling(q: Q, ctx: GoogleCtx, row: Row, notify?: Notify): Promise<{ billing: GoogleBilling; active: boolean }> {
  const st = await googleClientState(at(ctx, row.customer_id, await managerOf(ctx)));
  await q("update google_ad_accounts set billing = $2, billing_checked_at = now(), updated_at = now() where id = $1", [row.id, st.billing]);
  if (row.advertiser_id && st.billing === "none" && row.billing !== "none") {
    await tellAdmins(q, notify, `Add Google payment: ${row.name}`, "Its Google Ads account needs billing before ads can run. Admin → Ad accounts.");
  }
  return st;
}

/** The advertiser's own Google Ads account, set up now if it has none. Safe to call twice at once: only one call does the work. */
export async function ensureGoogleAccount(q: Q, ctx: GoogleCtx, a: Advertiser, notify?: Notify): Promise<Row> {
  const cur = await googleAccountRow(q, a.id);
  if (cur?.customer_id) return cur;
  const name = `${a.name} - ads`.slice(0, 100);
  const [claim] = await q(`insert into google_ad_accounts (id, advertiser_id, owner_id, name, status) values ($1,$2,$3,$4,'creating')
      on conflict (advertiser_id) do update set status = 'creating', updated_at = now()
        where google_ad_accounts.customer_id is null and (google_ad_accounts.status <> 'creating' or google_ad_accounts.updated_at < now() - interval '3 minutes')
      returning *`, [randomUUID(), a.id, a.ownerId, name]);
  if (!claim) throw new Error("Its Google Ads account is being set up. Try again in a minute.");
  // Only so many characters of the id: enough to find an account again if the answer was lost halfway.
  const tag = `tsq-${a.id.replace(/-/g, "").slice(-10)}`;
  const label = `${name.slice(0, 80)} ${tag}`;
  try {
    const manager = await managerOf(ctx);
    let [row] = await q(`with s as (delete from google_ad_accounts where id = (select id from google_ad_accounts where advertiser_id is null and customer_id is not null
                                 order by (billing = 'ok') desc, created_at limit 1 for update skip locked) returning customer_id, billing)
      update google_ad_accounts g set customer_id = s.customer_id, billing = s.billing, status = 'ready', error = null, updated_at = now() from s where g.id = $1 returning g.*`, [claim.id]) as Row[];
    if (!row) {
      const made = (await googleClients(at(ctx, manager, manager))).find((x) => x.name.includes(tag));
      const id = made?.id ?? await googleCreateClient(at(ctx, manager, manager), label);
      // Saved before anything else can fail, so a retry never makes a second one.
      [row] = await q("update google_ad_accounts set customer_id = $2, status = 'ready', error = null, updated_at = now() where id = $1 returning *", [claim.id, id]);
    }
    await googleRenameClient(at(ctx, row.customer_id, manager), label).catch(() => null);
    await checkGoogleBilling(q, ctx, { ...row, billing: "unknown" }, notify).catch(() => null);
    return (await googleAccountRow(q, a.id))!;
  } catch (e) {
    await q("update google_ad_accounts set status = case when customer_id is null then 'needs_account' else status end, error = $2, updated_at = now() where id = $1", [claim.id, msg(e)]);
    if (claim.error !== msg(e)) await tellAdmins(q, notify, `Set up a Google Ads account: ${a.name}`, `Topsqill couldn't create one automatically (${msg(e)}). Add one by hand in Admin → Ad accounts.`);
    throw new Error(`${a.name} has no Google Ads account yet: ${msg(e)} Add one in Admin → Ad accounts.`);
  }
}

/** The account a new Search or YouTube campaign launches in. Another business never lands in Topsqill's own; one that can't pay is refused. */
export async function googleLaunchTarget(q: Q, base: GoogleCtx, c: { business_id?: string | null; owner_id: string }, notify?: Notify): Promise<GoogleCtx> {
  const a = await advertiserOf(q, c);
  if (await usesMainGoogle(q, a)) return base;
  const acc = await ensureGoogleAccount(q, base, a, notify);
  const st = await checkGoogleBilling(q, base, acc, notify);
  if (!st.active) throw new Error(`${a.name}'s Google Ads account isn't active. Open it in Google Ads.`);
  if (st.billing !== "ok") throw new Error(`${a.name}'s Google Ads account has no payment set up. Add it in Google Ads (see Admin → Ad accounts), then approve again.`);
  return at(base, acc.customer_id, await managerOf(base));
}

/** Accounts under the manager that nobody has used: rupees, active, never spent anything, not already taken. */
export async function unusedGoogleAccounts(q: Q, ctx: GoogleCtx) {
  const manager = await managerOf(ctx);
  const taken = new Set((await q("select customer_id from google_ad_accounts where customer_id is not null")).map((r) => r.customer_id));
  const free = (await googleClients(at(ctx, manager, manager))).filter((x) => x.id !== ctx.customerId && !taken.has(x.id) && x.currency === "INR" && x.active).slice(0, 20);
  const states = await Promise.all(free.map((x) => googleClientState(at(ctx, x.id, manager)).catch(() => null)));
  return free.map((x, i) => ({ ...x, state: states[i] })).filter((x) => x.state && x.state.spentPaise === 0).map((x) => ({ accountId: x.id, name: x.name, billing: x.state!.billing }));
}

/** An account an admin made by hand: checked, then kept as a spare or given to one advertiser. */
export async function adoptGoogleAccount(q: Q, ctx: GoogleCtx, customerId: string, a?: Advertiser, notify?: Notify) {
  const id = customerId.replace(/\D/g, "");
  if (id.length !== 10) throw new Error("Enter the Google Ads customer ID: 10 digits, like 123-456-7890.");
  if (id === ctx.customerId) throw new Error("That's Topsqill's main Google Ads account.");
  const manager = await managerOf(ctx);
  const acc = (await googleClients(at(ctx, manager, manager))).find((x) => x.id === id);
  if (!acc) throw new Error("That account isn't in Topsqill's Google Ads manager account.");
  if (!acc.active) throw new Error("That Google Ads account isn't active.");
  if (acc.currency !== "INR") throw new Error(`That account is in ${acc.currency}. It must be in rupees (INR).`);
  const [has] = await q("select * from google_ad_accounts where customer_id = $1", [id]);
  if (has?.advertiser_id && has.advertiser_id !== a?.id) throw new Error(`That account already belongs to ${has.name}.`);
  const st = await googleClientState(at(ctx, id, manager));
  if (!has && st.spentPaise > 0) throw new Error("That account has already run ads. Each business needs a new, unused one.");
  if (!a) {
    if (!has) await q("insert into google_ad_accounts (id, customer_id, name, status, billing, billing_checked_at) values ($1,$2,$3,'ready',$4,now())", [randomUUID(), id, acc.name.slice(0, 120), st.billing]);
    return;
  }
  const cur = await googleAccountRow(q, a.id);
  if (cur?.customer_id && cur.customer_id !== id) throw new Error(`${a.name} already has a Google Ads account.`);
  if (has && !has.advertiser_id) await q("delete from google_ad_accounts where id = $1", [has.id]);
  await q(`insert into google_ad_accounts (id, customer_id, advertiser_id, owner_id, name, status) values ($1,$2,$3,$4,$5,'ready')
           on conflict (advertiser_id) do update set customer_id = excluded.customer_id, name = excluded.name, status = 'ready', error = null, updated_at = now()`,
    [randomUUID(), id, a.id, a.ownerId, `${a.name} - ads`.slice(0, 100)]);
  await checkGoogleBilling(q, ctx, (await googleAccountRow(q, a.id))!, notify);
}

/** The worker's regular look: accounts that can't pay yet (healthy ones daily), and businesses still waiting for one now that a spare exists. */
export async function refreshGoogleAccounts(q: Q, notify?: Notify, everything = false) {
  const ctx = await googleCtx(await loadAds(q));
  if (!ctx) return;
  for (const w of await q(`select advertiser_id, owner_id, name from google_ad_accounts where status = 'needs_account' and customer_id is null
                             and exists (select 1 from google_ad_accounts where advertiser_id is null and customer_id is not null) order by created_at limit 20`)) {
    const [b] = await q("select id from businesses where id = $1", [w.advertiser_id]);
    await ensureGoogleAccount(q, ctx, await advertiserOf(q, { business_id: b?.id ?? null, owner_id: w.owner_id }), notify).catch(() => null);
  }
  for (const r of await q(`select * from google_ad_accounts where customer_id is not null and ($1 or billing_checked_at is null or billing_checked_at < now() - (case when billing = 'ok' then interval '1 day' else interval '15 minutes' end)) limit 200`, [everything])) {
    await checkGoogleBilling(q, ctx, r, notify).catch(() => null);
  }
}
