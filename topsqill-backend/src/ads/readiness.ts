import type { Q } from "./db";
import { linkedinCheck, type LinkedInCtx } from "./linkedin";
import type { AdsSettings } from "./settings";
import { adsSecret, secretLabel } from "./secrets";
import { metaRead, metaPageLeadsSubscribed, pageToken, type MetaCtx } from "./meta";
import { googleCheck, type GoogleCtx } from "./google";
import { youtubeOAuth, youtubeChannel } from "./youtube-upload";
import { checkKeys } from "./razorpay";
import { env } from "../common/env";

/**
 * The go-live checklist behind Admin → Ads → "Check connections": every piece Topsqill's managed ads
 * need, checked against Meta, Google and Razorpay with the stored keys, each with the exact fix.
 * "fail" blocks ads (or a feature), "warn" works but needs a look, "off" is an optional feature not set.
 */
export type CheckState = "ok" | "warn" | "fail" | "off";
export type CheckItem = { key: string; group: "meta" | "google" | "linkedin" | "payments" | "general"; label: string; state: CheckState; detail?: string; fix?: string; action?: "subscribe-page" };

// What the system user token needs (pages_manage_metadata: to subscribe the Page to lead webhooks).
export const META_PERMISSIONS = ["ads_management", "leads_retrieval", "pages_manage_ads", "pages_read_engagement", "pages_manage_metadata", "pages_show_list"];
const ACCOUNT_STATUS: Record<number, string> = { 1: "active", 2: "disabled", 3: "unsettled (a payment is due)", 7: "under risk review", 8: "pending settlement", 9: "in grace period", 100: "closing", 101: "closed" };
const msg = (e: unknown) => (e as Error).message ?? String(e);

/** The last lead Meta delivered to the webhook, kept whether or not it matched a Topsqill campaign (test leads don't). */
export type WebhookDelivery = { at: string; leadId?: string; result: "added" | "no-campaign" | "error"; error?: string };
const utc = (at: string) => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Called for every leadgen change Meta sends, so the checklist can prove the webhook works even before the first ad runs. */
export async function recordWebhookDelivery(q: Q, d: WebhookDelivery) {
  await q(`insert into app_settings (key, value, updated_at) values ('ads_webhook', $1, now())
           on conflict (key) do update set value = excluded.value, updated_at = now()`, [JSON.stringify({ meta: { ...d, error: d.error?.slice(0, 300) } })]).catch(() => null);
}

function webhookItem(s: AdsSettings, lastMetaLeadAt?: string | null, delivery?: WebhookDelivery | null): CheckItem {
  const base = { key: "meta.webhook", group: "meta" as const, label: "Leads webhook" };
  if (!s.meta.webhookVerifyToken) return { ...base, state: "fail", detail: "No verify word set", fix: "Type any word in “Webhook verify word”, save, and use the same word in Meta app → Webhooks → Page (field: leadgen)." };
  if (delivery?.result === "error" && (!lastMetaLeadAt || new Date(delivery.at) > new Date(lastMetaLeadAt)))
    return { ...base, state: "warn", detail: `Meta delivered a lead at ${utc(delivery.at)}, but Topsqill couldn't take it: ${delivery.error ?? "unknown error"}`,
      fix: delivery.error?.startsWith("refused")
        ? "Copy the App secret from developers.facebook.com → the app with the webhook → App settings → Basic, put it in the server's .env as META_APP_SECRET, restart, and send another test lead."
        : "Check the token has leads_retrieval and the system user has full access to the Page, then send another test lead." };
  if (lastMetaLeadAt) return { ...base, state: "ok", detail: `Last form lead arrived ${utc(lastMetaLeadAt)}` };
  if (delivery) return { ...base, state: "ok", detail: `Working: Meta delivered a lead at ${utc(delivery.at)}. It came from a form no Topsqill campaign made (for example a test lead), so it wasn't added to anyone's leads.` };
  return { ...base, state: "warn", detail: "Verify word is set; no form lead has arrived yet",
    fix: "Meta app → Webhooks → Page: callback URL below, the same verify word, subscribe to leadgen. Then send a test lead from the Lead Ads Testing Tool." };
}

export async function metaReadiness(ctx: MetaCtx | null, s: AdsSettings, lastMetaLeadAt?: string | null, delivery?: WebhookDelivery | null): Promise<CheckItem[]> {
  const out: CheckItem[] = [];
  const add = (i: Omit<CheckItem, "group">) => out.push({ group: "meta", ...i });
  if (!ctx) {
    add({ key: "meta.setup", label: "Meta connection", state: "fail", detail: "Missing: " + [!(await adsSecret("meta-ads-token")) && "system user token", !s.meta.adAccountId && "ad account id", !s.meta.pageId && "Page id"].filter(Boolean).join(", "),
      fix: `Business settings → System users: make a token for Topsqill's app with the permissions below, store it as ${secretLabel("meta-ads-token")}, and fill in the ad account and Page ids here.` });
    return out;
  }

  try {
    const me = await metaRead<{ id: string; name?: string }>(ctx, "me", "id,name");
    add({ key: "meta.token", label: "Meta token", state: "ok", detail: `Works (${me.name ?? me.id})` });
  } catch (e) {
    add({ key: "meta.token", label: "Meta token", state: "fail", detail: msg(e), fix: `Make a new system user token (Business settings → System users → Generate token) and save it as ${secretLabel("meta-ads-token")}.` });
    return out;   // nothing else can be read without a working token
  }

  try {
    const p = await metaRead<{ data?: { permission: string; status: string }[] }>(ctx, "me/permissions", "permission,status");
    const granted = new Set((p.data ?? []).filter((x) => x.status === "granted").map((x) => x.permission));
    const missing = META_PERMISSIONS.filter((x) => !granted.has(x));
    add(missing.length
      ? { key: "meta.permissions", label: "Token permissions", state: "fail", detail: `Missing: ${missing.join(", ")}`, fix: "Generate the system user token again with these permissions ticked." }
      : { key: "meta.permissions", label: "Token permissions", state: "ok", detail: "All granted" });
  } catch (e) {
    add({ key: "meta.permissions", label: "Token permissions", state: "warn", detail: `Couldn't read them (${msg(e)}). The checks below still show what works.` });
  }

  try {
    const a = await metaRead<{ name?: string; account_status?: number; currency?: string; timezone_name?: string; tos_accepted?: Record<string, number> }>(ctx, `act_${ctx.adAccountId}`, "name,account_status,currency,timezone_name,tos_accepted");
    const st = a.account_status ?? 0;
    add(st === 1
      ? { key: "meta.account", label: "Ad account", state: "ok", detail: `${a.name ?? ctx.adAccountId} · active` }
      : { key: "meta.account", label: "Ad account", state: "fail", detail: `${a.name ?? ctx.adAccountId} is ${ACCOUNT_STATUS[st] ?? `status ${st}`}`, fix: "Open the ad account in Meta Ads Manager → Account overview and fix what Meta shows (payment method, review)." });
    if (a.currency && a.currency !== "INR") add({ key: "meta.currency", label: "Ad account currency", state: "fail", detail: `${a.currency}: budgets and wallet charges are in rupees`, fix: "Use an ad account set to Indian rupees (INR). Meta can't change an account's currency; make a new one." });
    if (a.timezone_name && a.timezone_name !== "Asia/Kolkata") add({ key: "meta.timezone", label: "Ad account time zone", state: "warn", detail: `${a.timezone_name}: start dates and daily results are counted in India time`, fix: "Use an ad account in Asia/Kolkata time." });
    add(a.tos_accepted?.custom_audience_tos === 1
      ? { key: "meta.audienceTerms", label: "Custom Audience terms", state: "ok", detail: "Accepted (audiences from members' leads work)" }
      : { key: "meta.audienceTerms", label: "Custom Audience terms", state: "warn", detail: "Not accepted yet: members can't build audiences from their leads",
        fix: `Accept them once: business.facebook.com/ads/manage/customaudiences/tos/?act=${ctx.adAccountId}` });
  } catch (e) {
    add({ key: "meta.account", label: "Ad account", state: "fail", detail: msg(e), fix: "Check the ad account id and that the system user is assigned to the ad account (Business settings → System users → Assign assets)." });
  }

  try {
    await pageToken(ctx);
    const p = await metaRead<{ name?: string; leadgen_tos_accepted?: boolean }>(ctx, ctx.pageId, "name,leadgen_tos_accepted");
    add({ key: "meta.page", label: "Facebook Page", state: "ok", detail: p.name ?? ctx.pageId });
    add(p.leadgen_tos_accepted === false
      ? { key: "meta.leadTerms", label: "Lead ads terms", state: "fail", detail: "Not accepted on the Page: lead form ads can't run", fix: `Accept them once as a Page admin: facebook.com/ads/leadgen/tos?page_id=${ctx.pageId}` }
      : { key: "meta.leadTerms", label: "Lead ads terms", state: p.leadgen_tos_accepted ? "ok" : "warn", detail: p.leadgen_tos_accepted ? "Accepted" : "Meta didn't say; if lead ads fail, accept them on the Page" });
    try {
      const sub = await metaPageLeadsSubscribed(ctx);
      add(sub
        ? { key: "meta.pageLeads", label: "Page sends leads to Topsqill", state: "ok", detail: "Subscribed to lead webhooks" }
        : { key: "meta.pageLeads", label: "Page sends leads to Topsqill", state: "fail", detail: "Not subscribed: form leads would never reach members", fix: "Press Subscribe the Page.", action: "subscribe-page" });
    } catch (e) {
      add({ key: "meta.pageLeads", label: "Page sends leads to Topsqill", state: "warn", detail: msg(e), fix: "Press Subscribe the Page.", action: "subscribe-page" });
    }
  } catch (e) {
    add({ key: "meta.page", label: "Facebook Page", state: "fail", detail: msg(e), fix: "Check the Page id and that the system user is assigned to the Page with full control." });
  }

  // In production a lead webhook without a valid signature is refused, so without the app secret no form lead ever arrives.
  add(env.META_APP_SECRET
    ? { key: "meta.appSecret", label: "Meta app secret", state: "ok", detail: "Set (lead webhooks are verified)" }
    : { key: "meta.appSecret", label: "Meta app secret", state: "fail", detail: "META_APP_SECRET isn't set: every form lead from Facebook would be refused",
      fix: "developers.facebook.com → your app → App settings → Basic → App secret (Show). Put it in the server's .env as META_APP_SECRET and restart." });

  add(webhookItem(s, lastMetaLeadAt, delivery));
  if (s.meta.testLaunch) add({ key: "meta.testLaunch", label: "Test launches", state: "warn", detail: "On: approved campaigns are built on Meta but stay paused, so nothing runs or spends",
    fix: "Untick “Test launches” in the Meta section and save before running real campaigns." });

  if (s.meta.instagramUserId) {
    try {
      const ig = await metaRead<{ username?: string }>(ctx, s.meta.instagramUserId, "username");
      add({ key: "meta.instagram", label: "Instagram account", state: "ok", detail: ig.username ? `@${ig.username}` : s.meta.instagramUserId });
    } catch (e) {
      add({ key: "meta.instagram", label: "Instagram account", state: "warn", detail: msg(e), fix: "Check the Instagram account id, or clear it: ads then show on Instagram as the Facebook Page." });
    }
  } else {
    add({ key: "meta.instagram", label: "Instagram account", state: "off", detail: "Not set: Instagram ads show as the Facebook Page" });
  }

  if (s.meta.crmDatasetId) {
    try {
      const token = (await adsSecret("meta-capi-token")) || ctx.token;
      const d = await metaRead<{ name?: string; is_unavailable?: boolean }>({ token, version: ctx.version }, s.meta.crmDatasetId, "name,is_unavailable");
      add(d.is_unavailable
        ? { key: "meta.crm", label: "Lead-quality feedback (CRM dataset)", state: "fail", detail: `${d.name ?? s.meta.crmDatasetId} is unavailable`, fix: "Use another CRM dataset in Events Manager." }
        : { key: "meta.crm", label: "Lead-quality feedback (CRM dataset)", state: s.meta.crmTestEventCode ? "warn" : "ok", detail: `${d.name ?? s.meta.crmDatasetId}${s.meta.crmTestEventCode ? " · test mode: events go to Test events only" : ""}`, fix: s.meta.crmTestEventCode ? "Clear the test event code to go live." : undefined });
    } catch (e) {
      add({ key: "meta.crm", label: "Lead-quality feedback (CRM dataset)", state: "fail", detail: msg(e), fix: `Share the dataset with the system user, or store the dataset's own token as ${secretLabel("meta-capi-token")}.` });
    }
  } else {
    add({ key: "meta.crm", label: "Lead-quality feedback (CRM dataset)", state: "off", detail: "Optional: set a CRM dataset id to send lead stages to Meta" });
  }
  return out;
}

export async function googleReadiness(ctx: GoogleCtx | null): Promise<CheckItem[]> {
  if (!ctx) return [{ key: "google.setup", group: "google", label: "Google Ads", state: "off", detail: "Not set up: campaigns run on Facebook and Instagram only",
    fix: "Optional: store the developer token and OAuth secrets and fill in the customer id." }];
  try {
    const g = await googleCheck(ctx);
    const items: CheckItem[] = [{ key: "google.account", group: "google", label: "Google Ads account", state: "ok", detail: `${g.account}${g.currency ? ` · ${g.currency}` : ""}` }];
    if (g.currency && g.currency !== "INR") items.push({ key: "google.currency", group: "google", label: "Google Ads currency", state: "fail", detail: `${g.currency}: budgets are in rupees`, fix: "Use a Google Ads account set to INR." });
    items.push(await youtubeUploadReadiness());
    return items;
  } catch (e) {
    return [{ key: "google.account", group: "google", label: "Google Ads account", state: "fail", detail: msg(e), fix: "Check the developer token's access level, the OAuth refresh token and the customer/manager ids." }];
  }
}

/** Whether Topsqill can put members' videos on its own YouTube channel for YouTube ads. */
async function youtubeUploadReadiness(): Promise<CheckItem> {
  const o = await youtubeOAuth();
  if (!o) return { key: "youtube.upload", group: "google", label: "YouTube uploads", state: "off", detail: "Off: members paste a YouTube link for YouTube ads",
    fix: "Optional: store the youtube-oauth secret (sign-in of the channel's owner with the youtube.upload scope) so Topsqill uploads members' videos itself." };
  try {
    const ch = await youtubeChannel(o);
    return { key: "youtube.upload", group: "google", label: "YouTube uploads", state: "ok", detail: `Members' videos go to "${ch.title}" (unlisted). If Google hasn't audited the app yet, its uploads stay private and can't run as ads.` };
  } catch (e) {
    return { key: "youtube.upload", group: "google", label: "YouTube uploads", state: "fail", detail: msg(e), fix: "Check the youtube-oauth secret: the sign-in needs the youtube.upload and youtube.readonly scopes." };
  }
}

export async function linkedinReadiness(ctx: LinkedInCtx | null): Promise<CheckItem[]> {
  if (!ctx) return [{ key: "linkedin.setup", group: "linkedin", label: "LinkedIn ads", state: "off", detail: "Not set up: LinkedIn isn't offered to members",
    fix: "Optional: once LinkedIn approves the Advertising API, store the linkedin-ads-oauth secret and fill in the ad account and page ids." }];
  try {
    const a = await linkedinCheck(ctx);
    const items: CheckItem[] = [{ key: "linkedin.account", group: "linkedin", label: "LinkedIn ad account", state: "ok", detail: `${a.name}${a.currency ? ` · ${a.currency}` : ""}` }];
    if (a.currency && a.currency !== ctx.currency) items.push({ key: "linkedin.currency", group: "linkedin", label: "LinkedIn currency", state: "fail", detail: `The account is in ${a.currency}, settings say ${ctx.currency}`, fix: "Set the account currency in the settings to match the ad account." });
    return items;
  } catch (e) {
    return [{ key: "linkedin.account", group: "linkedin", label: "LinkedIn ad account", state: "fail", detail: msg(e), fix: "Check the app's Advertising API access, the refresh token and the ad account id." }];
  }
}

export async function paymentsReadiness(s: AdsSettings): Promise<CheckItem[]> {
  const secret = await adsSecret("razorpay-key-secret");
  const out: CheckItem[] = [];
  if (!s.razorpay.keyId || !secret) {
    out.push({ key: "pay.keys", group: "payments", label: "Razorpay", state: "fail", detail: "Key id or key secret missing: members can't add money", fix: `Razorpay → Settings → API keys: put the key id here and the secret in ${secretLabel("razorpay-key-secret")}.` });
  } else {
    const r = await checkKeys(s.razorpay.keyId, secret).catch((e) => ({ ok: false, error: msg(e) }));
    out.push(r.ok
      ? { key: "pay.keys", group: "payments", label: "Razorpay", state: s.razorpay.keyId.startsWith("rzp_test_") ? "warn" : "ok", detail: s.razorpay.keyId.startsWith("rzp_test_") ? "Test keys: no real money moves" : "Live keys work" }
      : { key: "pay.keys", group: "payments", label: "Razorpay", state: "fail", detail: ("error" in r && r.error) || "Keys refused", fix: "Copy the key id and secret again from Razorpay → Settings → API keys." });
  }
  out.push((await adsSecret("razorpay-webhook-secret"))
    ? { key: "pay.webhook", group: "payments", label: "Razorpay webhook", state: "ok", detail: "Secret set" }
    : { key: "pay.webhook", group: "payments", label: "Razorpay webhook", state: "warn", detail: "No webhook secret: a payment whose page was closed early is only credited when the member returns", fix: `Razorpay → Webhooks: add the URL below with payment.captured and order.paid, and store its secret as ${secretLabel("razorpay-webhook-secret")}.` });
  return out;
}

/** The one-line summary for the top of the list. */
export function overall(items: CheckItem[], enabled: boolean): CheckItem {
  const metaOk = items.some((i) => i.key === "meta.account" && i.state === "ok") && !items.some((i) => i.group === "meta" && i.state === "fail" && i.key !== "meta.crm");
  const googleOk = items.some((i) => i.key === "google.account" && i.state === "ok") && !items.some((i) => i.group === "google" && i.state === "fail");
  const payOk = !items.some((i) => i.key === "pay.keys" && i.state === "fail") && !items.some((i) => i.key === "general.site" && i.state === "fail");
  const ready = (metaOk || googleOk) && payOk;
  return { key: "general.ready", group: "general", label: "Ready to run ads", state: ready ? (enabled ? "ok" : "warn") : "fail",
    detail: ready
      ? `${[metaOk && "Facebook/Instagram", googleOk && "Google"].filter(Boolean).join(" and ")} ready${enabled ? "; members can run ads" : ". Tick “Members can run ads” and save to open it up."}`
      : `Not yet: fix the items marked ✕${enabled ? ". Members can see ads but campaigns won't launch until then." : "."}` };
}

/** The site ads send people to (and the lead form's privacy link): it must open. */
export async function siteReadiness(): Promise<CheckItem[]> {
  const base = (process.env.WEB_URL ?? env.WEB_URL ?? "").replace(/\/$/, "");
  const ok = await fetch(`${base}/privacy`, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(8000) }).then((r) => r.ok).catch(() => false);
  return [ok
    ? { key: "general.site", group: "general", label: "Ad links", state: "ok", detail: `Ads and lead forms link to ${base}` }
    : { key: "general.site", group: "general", label: "Ad links", state: "fail", detail: `Ads and the lead form's privacy link would point to ${base}, which doesn't open`,
      fix: "Set WEB_URL in the server's .env to the live site (for example https://topsqill.tech) and restart." }];
}

export async function readinessReport(q: Q, s: AdsSettings, metaC: MetaCtx | null, googleC: GoogleCtx | null, linkedinC: LinkedInCtx | null = null) {
  const [last] = await q<{ at: string | null }>("select max(created_at) as at from leads where source = 'meta'");
  const [hook] = await q<{ value: { meta?: WebhookDelivery } }>("select value from app_settings where key = 'ads_webhook'").catch(() => []);
  const [site, meta, google, li, pay] = await Promise.all([siteReadiness(), metaReadiness(metaC, s, last?.at ?? null, hook?.value?.meta ?? null), googleReadiness(googleC), linkedinReadiness(linkedinC), paymentsReadiness(s)]);
  const items = [...site, ...meta, ...google, ...li, ...pay];
  return { items: [overall(items, s.enabled), ...items] };
}
