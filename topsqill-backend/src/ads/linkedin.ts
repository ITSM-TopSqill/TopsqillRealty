/**
 * LinkedIn ads on Topsqill's own LinkedIn ad account, through the LinkedIn Marketing API (versioned
 * REST, https://api.linkedin.com/rest/). One campaign group + one Sponsored Content campaign per
 * Topsqill campaign, sending people to the listing page (objective WEBSITE_VISIT, manual cost per
 * click), with a single-image ad posted as Topsqill's LinkedIn page.
 *
 * Needs LinkedIn's approval of Topsqill's app for the Advertising API (scopes rw_ads, r_ads_reporting,
 * w_organization_social). Until then the platform stays "Not available yet".
 */

import { targetingCriteria, countQuery, type LinkedInAudience } from "./linkedin-audience";

export class LinkedInAdsError extends Error {}

export type LinkedInCtx = {
  version: string;                 // LinkedIn-Version, YYYYMM
  adAccountId: string;             // digits of urn:li:sponsoredAccount:…
  organizationId: string;          // digits of urn:li:organization:… (Topsqill's LinkedIn page)
  currency: string;                // the ad account's currency (budgets must match it)
  maxCpcInr: number;               // the most Topsqill pays for one click
  oauth: { client_id: string; client_secret: string; refresh_token: string };
};

const API = "https://api.linkedin.com/rest";
/** LinkedIn's own minimum daily budget is about US$10; ₹1,000 keeps clear of it. */
export const LI_MIN_DAILY_PAISE = 100_000;
export const LI_LIMITS = { commentary: 600, headline: 70 } as const;

let token: { v: string; until: number; key: string } | null = null;
async function accessToken(ctx: LinkedInCtx) {
  const key = ctx.oauth.refresh_token.slice(-12);
  if (token && token.key === key && token.until > Date.now() + 60_000) return token.v;
  const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: ctx.oauth.refresh_token, client_id: ctx.oauth.client_id, client_secret: ctx.oauth.client_secret }),
  });
  const j = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !j.access_token) throw new LinkedInAdsError(`LinkedIn sign-in failed: ${j.error_description ?? res.status}. Reconnect LinkedIn in Admin → Ads.`);
  token = { v: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000, key };
  return token.v;
}

async function call<T = any>(ctx: LinkedInCtx, method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<{ id: string | null; data: T }> {
  const res = await fetch(path.startsWith("http") ? path : `${API}/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${await accessToken(ctx)}`, "linkedin-version": ctx.version, "x-restli-protocol-version": "2.0.0",
      ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return {}; } })() : {};
  if (!res.ok) throw new LinkedInAdsError(`LinkedIn (${stepOf(method, path)}): ${linkedinErrorText(data, res.status)}`);
  return { id: res.headers.get("x-restli-id"), data: data as T };
}

/** Which step a request is, for error messages. */
function stepOf(method: string, path: string) {
  if (path.includes("adCampaignGroups")) return "campaign group";
  if (path.includes("creatives")) return "ad";
  if (path.includes("images")) return "photo upload";
  if (path.includes("adCampaigns")) return method === "POST" && !/adCampaigns\/\d/.test(path) ? "campaign" : "campaign update";
  if (path.includes("adTargetingEntities")) return "location lookup";
  if (path.includes("adAnalytics")) return "results";
  if (path.includes("audienceCounts")) return "audience size";
  return "request";
}

/** LinkedIn's message plus each field it refused (errorDetails.inputErrors), in one line. */
export function linkedinErrorText(data: unknown, status: number) {
  const d = (data ?? {}) as { message?: string; errorDetails?: { inputErrors?: { description?: string; code?: string; input?: { inputPath?: { fieldPath?: string } } }[] } };
  const fields = (d.errorDetails?.inputErrors ?? []).map((e) => [e.input?.inputPath?.fieldPath, e.description ?? e.code].filter(Boolean).join(": ")).filter(Boolean);
  const base = d.message ?? `error ${status}`;
  return (fields.length ? `${base.replace(/ Please see errorDetails for more information\.?/, "")} ${fields.join("; ")}` : base).slice(0, 900);
}

const urn = { account: (id: string) => `urn:li:sponsoredAccount:${id}`, org: (id: string) => `urn:li:organization:${id}` };
const money = (paise: number, currency: string) => ({ amount: (Math.round(paise) / 100).toFixed(2), currencyCode: currency });
const fit = (s: string, n: number) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`; };
/** "urn:li:sponsoredCampaign:123" → "123" (LinkedIn returns either form in x-restli-id). */
export const idOf = (u: string | null | undefined) => String(u ?? "").split(":").pop() ?? "";

export type LinkedInAd = {
  name: string; finalUrl: string; dailyBudgetPaise: number; startsAt?: Date;
  headline: string; commentary: string; imageUrl: string;
  /** LinkedIn location urns (urn:li:geo:…) the ads show in. */
  locations: string[];
  /** Text versions to run side by side (up to 3); the first is headline/commentary when empty. */
  versions?: LinkedInVersion[];
  /** Professional targeting on top of the locations (job functions, seniority, company size). */
  audience?: LinkedInAudience | null;
};
export type LinkedInVersion = { headline: string; commentary: string };

/** One single-image ad posted as Topsqill's LinkedIn page, in a campaign. */
export function linkedinCreativeBody(ctx: Pick<LinkedInCtx, "adAccountId" | "organizationId">, campaignUrn: string, imageUrn: string, finalUrl: string, v: LinkedInVersion) {
  return {
    creative: {
      inlineContent: {
        post: {
          adContext: { dscAdAccount: urn.account(ctx.adAccountId), dscStatus: "ACTIVE" },
          author: urn.org(ctx.organizationId),
          commentary: fit(v.commentary, LI_LIMITS.commentary),
          visibility: "PUBLIC", lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
          contentCallToActionLabel: "LEARN_MORE", contentLandingPage: finalUrl,
          content: { media: { title: fit(v.headline, LI_LIMITS.headline), id: imageUrn } },
        },
      },
      campaign: campaignUrn, intendedStatus: "ACTIVE",
    },
  };
}

/** The text versions to launch: the given ones (or the ad's own text), duplicates dropped, at most 3. */
export function linkedinVersions(ad: Pick<LinkedInAd, "headline" | "commentary" | "versions">) {
  const all = [{ headline: ad.headline, commentary: ad.commentary }, ...(ad.versions ?? [])]
    .map((v) => ({ headline: String(v.headline ?? "").trim(), commentary: String(v.commentary ?? "").trim() }))
    .filter((v) => v.headline && v.commentary);
  const seen = new Set<string>();
  return all.filter((v) => { const k = `${v.headline}\u0000${v.commentary}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
}

/** The campaign group, campaign and ad bodies (pure, so they can be tested without LinkedIn). */
export function linkedinBodies(ctx: Pick<LinkedInCtx, "adAccountId" | "organizationId" | "currency" | "maxCpcInr">, ad: LinkedInAd, groupUrn = "urn:li:sponsoredCampaignGroup:0", campaignUrn = "urn:li:sponsoredCampaign:0", imageUrn = "urn:li:image:0") {
  if (!ad.locations.length) throw new LinkedInAdsError("LinkedIn needs at least one location.");
  const start = Math.max((ad.startsAt ?? new Date(0)).getTime(), Date.now() + 10 * 60_000);   // never in the past
  const t = Date.now();
  const daily = Math.max(ad.dailyBudgetPaise, LI_MIN_DAILY_PAISE);
  return {
    group: { account: urn.account(ctx.adAccountId), name: fit(`${ad.name} · ${t}`, 100), status: "ACTIVE", runSchedule: { start } },
    campaign: {
      account: urn.account(ctx.adAccountId), campaignGroup: groupUrn, name: fit(`${ad.name} · LinkedIn ${t}`, 100),
      type: "SPONSORED_UPDATES", objectiveType: "WEBSITE_VISIT",
      costType: "CPC", unitCost: money(Math.min(Math.max(ctx.maxCpcInr, 20), 5_000) * 100, ctx.currency),   // manual cost per click: the most paid per click
      dailyBudget: money(daily, ctx.currency),
      // The ad's language (English); LinkedIn has no en_IN. Where it shows is set by the location targeting.
      locale: { country: "US", language: "en" }, offsiteDeliveryEnabled: false, audienceExpansionEnabled: false,
      politicalIntent: "NOT_POLITICAL", creativeSelection: "OPTIMIZED",
      runSchedule: { start },
      targetingCriteria: targetingCriteria(ad.locations, ad.audience),
      status: "PAUSED",     // switched on once the ad exists
    },
    creative: linkedinCreativeBody(ctx, campaignUrn, imageUrn, ad.finalUrl, { headline: ad.headline, commentary: ad.commentary }),
  };
}

/** The ad account's name and currency, for Admin → Ads' checklist. */
export async function linkedinCheck(ctx: LinkedInCtx) {
  const r = await call<{ name?: string; currency?: string }>(ctx, "GET", `adAccounts/${ctx.adAccountId}`);
  return { name: r.data.name ?? `Account ${ctx.adAccountId}`, currency: r.data.currency ?? "" };
}

/** A LinkedIn location urn for a place name, via LinkedIn's typeahead; null when none matches. */
export async function linkedinGeo(ctx: LinkedInCtx, place: string) {
  const qs = `q=typeahead&queryVersion=QUERY_USES_URNS&facet=${encodeURIComponent("urn:li:adTargetingFacet:locations")}&query=${encodeURIComponent(place)}&locale=(language:en,country:IN)`;
  const r = await call<{ elements?: { urn?: string; name?: string }[] }>(ctx, "GET", `adTargetingEntities?${qs}`);
  const hits = r.data.elements ?? [];
  // Prefer a result in India; LinkedIn's names look like "Noida, Uttar Pradesh, India".
  return (hits.find((h) => /india/i.test(h.name ?? "")) ?? hits[0])?.urn ?? null;
}

/** Uploads a photo as Topsqill's LinkedIn page and waits until LinkedIn has processed it. */
async function uploadImage(ctx: LinkedInCtx, imageUrl: string) {
  const pic = await fetch(imageUrl, { signal: AbortSignal.timeout(20_000) });
  if (!pic.ok) throw new LinkedInAdsError("Couldn't read the photo for the LinkedIn ad.");
  const bytes = Buffer.from(await pic.arrayBuffer());
  const init = await call<{ value?: { uploadUrl?: string; image?: string } }>(ctx, "POST", "images?action=initializeUpload", { initializeUploadRequest: { owner: urn.org(ctx.organizationId) } });
  const { uploadUrl, image } = init.data.value ?? {};
  if (!uploadUrl || !image) throw new LinkedInAdsError("LinkedIn didn't give an upload address for the photo.");
  const put = await fetch(uploadUrl, { method: "PUT", headers: { authorization: `Bearer ${await accessToken(ctx)}` }, body: bytes });
  if (!put.ok) throw new LinkedInAdsError(`LinkedIn refused the photo (${put.status}).`);
  for (let i = 0; i < 10; i++) {
    const st = await call<{ status?: string }>(ctx, "GET", `images/${encodeURIComponent(image)}`).catch(() => null);
    if (st?.data.status === "AVAILABLE") return image;
    if (st?.data.status === "PROCESSING_FAILED") throw new LinkedInAdsError("LinkedIn couldn't process the photo; try a different one.");
    await new Promise((r) => setTimeout(r, 2_000));
  }
  return image;    // still processing: LinkedIn usually accepts the ad and finishes in the background
}

/** Creates the campaign group, campaign and ad, then switches the campaign on. */
export async function linkedinLaunch(ctx: LinkedInCtx, ad: LinkedInAd) {
  const acct = `adAccounts/${ctx.adAccountId}`;
  const draft = linkedinBodies(ctx, ad);
  const g = await call(ctx, "POST", `${acct}/adCampaignGroups`, draft.group);
  const groupUrn = `urn:li:sponsoredCampaignGroup:${idOf(g.id)}`;
  // If the campaign is refused, archive the empty group so failed tries don't pile up in Campaign Manager.
  const c = await call(ctx, "POST", `${acct}/adCampaigns`, linkedinBodies(ctx, ad, groupUrn).campaign).catch(async (e) => {
    await call(ctx, "POST", `${acct}/adCampaignGroups/${idOf(g.id)}`, { patch: { $set: { status: "ARCHIVED" } } }, { "x-restli-method": "PARTIAL_UPDATE" }).catch(() => null);
    throw e;
  });
  const campaignId = idOf(c.id);
  if (!campaignId) throw new LinkedInAdsError("LinkedIn: the campaign wasn't created.");
  const campaignUrn = `urn:li:sponsoredCampaign:${campaignId}`;
  const image = await uploadImage(ctx, ad.imageUrl);
  // One ad per text version; LinkedIn rotates them ("OPTIMIZED") and Topsqill pauses the weak ones later.
  const creatives: { n: number; id: string; headline: string; commentary: string }[] = [];
  for (const [i, v] of linkedinVersions(ad).entries()) {
    const id = await linkedinAddCreative(ctx, campaignUrn, image, ad.finalUrl, v);
    creatives.push({ n: i + 1, id, headline: v.headline, commentary: v.commentary });
  }
  await linkedinSetStatus(ctx, campaignId, true);
  return { campaignId, groupId: idOf(g.id), creativeId: creatives[0]?.id ?? "", creatives, image, finalUrl: ad.finalUrl, cpcPaise: Math.min(Math.max(ctx.maxCpcInr, 20), 5_000) * 100 };
}

const creativeUrn = (id: string) => (id.startsWith("urn:") ? id : `urn:li:sponsoredCreative:${id}`);

/** Adds one more ad (text version) to a campaign; returns its id. */
export async function linkedinAddCreative(ctx: LinkedInCtx, campaign: string, imageUrn: string, finalUrl: string, v: LinkedInVersion) {
  const campaignUrn = campaign.startsWith("urn:") ? campaign : `urn:li:sponsoredCampaign:${idOf(campaign)}`;
  const cr = await call(ctx, "POST", `adAccounts/${ctx.adAccountId}/creatives?action=createInline`, linkedinCreativeBody(ctx, campaignUrn, imageUrn, finalUrl, v));
  return cr.id ?? "";
}

/** Runs, pauses or archives one ad. */
export const linkedinSetCreative = (ctx: LinkedInCtx, creativeId: string, status: "ACTIVE" | "PAUSED" | "ARCHIVED") =>
  call(ctx, "POST", `adAccounts/${ctx.adAccountId}/creatives/${encodeURIComponent(creativeUrn(creativeId))}`, { patch: { $set: { intendedStatus: status } } }, { "x-restli-method": "PARTIAL_UPDATE" });

export type LinkedInCreativeState = { id: string; intended: string; review: string; reasons: string[] };

/** Each ad's run status and LinkedIn's review result (APPROVED, PENDING, REJECTED…). */
export async function linkedinCreatives(ctx: LinkedInCtx, campaignId: string): Promise<LinkedInCreativeState[]> {
  const c = encodeURIComponent(`urn:li:sponsoredCampaign:${idOf(campaignId)}`);
  const r = await call<{ elements?: { id?: string; intendedStatus?: string; review?: { status?: string; rejectionReasons?: unknown[] } }[] }>(
    ctx, "GET", `adAccounts/${ctx.adAccountId}/creatives?q=criteria&campaigns=List(${c})&count=20`);
  return (r.data.elements ?? []).filter((e) => e.id).map((e) => ({
    id: String(e.id), intended: String(e.intendedStatus ?? ""), review: String(e.review?.status ?? ""),
    reasons: (e.review?.rejectionReasons ?? []).map((x) => String(typeof x === "object" && x ? JSON.stringify(x) : x).replace(/_/g, " ").toLowerCase()).slice(0, 5),
  }));
}

/** Results per ad (creative urn → numbers). */
export async function linkedinCreativeStats(ctx: LinkedInCtx, campaignId: string) {
  const c = encodeURIComponent(`urn:li:sponsoredCampaign:${idOf(campaignId)}`);
  const r = await call<{ elements?: (Row & { pivotValues?: string[] })[] }>(ctx, "GET", `adAnalytics?q=analytics&pivot=CREATIVE&timeGranularity=ALL&dateRange=(start:(year:2024,month:1,day:1))&campaigns=List(${c})&fields=${FIELDS}`);
  return (r.data.elements ?? []).map((x) => ({ creative: String(x.pivotValues?.[0] ?? ""), ...toNumbers(x) })).filter((x) => x.creative);
}

const patch = (ctx: LinkedInCtx, campaignId: string, set: Record<string, unknown>) =>
  call(ctx, "POST", `adAccounts/${ctx.adAccountId}/adCampaigns/${idOf(campaignId)}`, { patch: { $set: set } }, { "x-restli-method": "PARTIAL_UPDATE" });

export const linkedinSetStatus = (ctx: LinkedInCtx, campaignId: string, on: boolean) => patch(ctx, campaignId, { status: on ? "ACTIVE" : "PAUSED" });
/** How many LinkedIn members match (LinkedIn's rounded "total"; 0 means under 300); null when LinkedIn won't say. */
export async function linkedinAudienceCount(ctx: LinkedInCtx, locations: string[], a?: LinkedInAudience | null): Promise<number | null> {
  const r = await call<{ elements?: { total?: number }[] }>(ctx, "GET", `audienceCounts?${countQuery(locations, a)}`).catch(() => null);
  const n = r?.data.elements?.[0]?.total;
  return typeof n === "number" ? n : null;
}

/** Changes who sees a running campaign. */
export const linkedinSetTargeting = (ctx: LinkedInCtx, campaignId: string, locations: string[], a?: LinkedInAudience | null) =>
  patch(ctx, campaignId, { targetingCriteria: targetingCriteria(locations, a) });

/** The most paid per click (manual CPC bid). */
export const linkedinSetBid = (ctx: LinkedInCtx, campaignId: string, cpcPaise: number) => patch(ctx, campaignId, { unitCost: money(cpcPaise, ctx.currency) });
export const linkedinSetBudget = (ctx: LinkedInCtx, campaignId: string, dailyPaise: number) => patch(ctx, campaignId, { dailyBudget: money(Math.max(dailyPaise, LI_MIN_DAILY_PAISE), ctx.currency) });

type Row = { impressions?: number; clicks?: number; landingPageClicks?: number; costInLocalCurrency?: string | number; oneClickLeads?: number; dateRange?: { start?: { year: number; month: number; day: number } } };
const FIELDS = "impressions,clicks,landingPageClicks,costInLocalCurrency,oneClickLeads,dateRange,pivotValues";
const ymd = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return `(year:${y},month:${m},day:${dd})`; };
const toNumbers = (r: Row) => ({ spendPaise: Math.round(Number(r.costInLocalCurrency ?? 0) * 100), clicks: Number(r.clicks ?? 0), impressions: Number(r.impressions ?? 0), leads: Number(r.oneClickLeads ?? 0) });

/** The campaign's results so far. */
export async function linkedinStats(ctx: LinkedInCtx, campaignId: string) {
  const c = encodeURIComponent(`urn:li:sponsoredCampaign:${idOf(campaignId)}`);
  const r = await call<{ elements?: Row[] }>(ctx, "GET", `adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=ALL&dateRange=(start:(year:2024,month:1,day:1))&campaigns=List(${c})&fields=${FIELDS}`);
  return toNumbers(r.data.elements?.[0] ?? {});
}

/** Results per day between two dates (YYYY-MM-DD, inclusive). */
export async function linkedinDaily(ctx: LinkedInCtx, campaignId: string, since: string, until: string) {
  const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!ok(since) || !ok(until)) throw new Error("Bad date range.");
  const c = encodeURIComponent(`urn:li:sponsoredCampaign:${idOf(campaignId)}`);
  const r = await call<{ elements?: Row[] }>(ctx, "GET", `adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY&dateRange=(start:${ymd(since)},end:${ymd(until)})&campaigns=List(${c})&fields=${FIELDS}`);
  return (r.data.elements ?? []).filter((x) => x.dateRange?.start).map((x) => {
    const s = x.dateRange!.start!;
    return { day: `${s.year}-${String(s.month).padStart(2, "0")}-${String(s.day).padStart(2, "0")}`, ...toNumbers(x), reach: null };
  });
}
