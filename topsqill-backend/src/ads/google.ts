/**
 * Google Search ads on Topsqill's own Google Ads account (REST API). A
 * campaign becomes: budget → Search campaign (paused) → area around the
 * property (or the city) and English → ad group → locality keywords →
 * responsive search ad pointing at the listing page. Created in one request,
 * so it either all exists or none of it does; then switched on.
 */
export type GoogleCtx = { version: string; customerId: string; loginCustomerId?: string; developerToken: string; oauth: { client_id: string; client_secret: string; refresh_token: string } };

export class GoogleAdsError extends Error {}

let tokenCache: { token: string; until: number; key: string } | null = null;
async function accessToken(ctx: GoogleCtx) {
  const key = ctx.oauth.refresh_token.slice(-12);
  if (tokenCache && tokenCache.key === key && Date.now() < tokenCache.until) return tokenCache.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: ctx.oauth.client_id, client_secret: ctx.oauth.client_secret, refresh_token: ctx.oauth.refresh_token }),
  });
  const j = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !j.access_token) throw new GoogleAdsError(`Google sign-in: ${j.error_description ?? j.error ?? res.status}`);
  tokenCache = { token: j.access_token, until: Date.now() + ((j.expires_in ?? 3600) - 120) * 1000, key };
  return j.access_token;
}

async function call<T = any>(ctx: GoogleCtx, path: string, body: unknown): Promise<T> {
  const res = await fetch(`https://googleads.googleapis.com/${ctx.version}/customers/${ctx.customerId}${path.startsWith(":") ? "" : "/"}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${await accessToken(ctx)}`, "developer-token": ctx.developerToken, "content-type": "application/json",
      ...(ctx.loginCustomerId ? { "login-customer-id": ctx.loginCustomerId } : {}),
    },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({})) as any;
  if (!res.ok) {
    const errs = (j?.error?.details?.[0]?.errors ?? []) as { message?: string; location?: { fieldPathElements?: { fieldName?: string; index?: number }[] }; trigger?: { stringValue?: string } }[];
    const where = (e: (typeof errs)[number]) => {
      const path = (e.location?.fieldPathElements ?? []).map((f) => f.fieldName).filter((f): f is string => !!f && !/operations$/i.test(f)).slice(-2).join(".");
      const value = e.trigger?.stringValue ? ` "${e.trigger.stringValue.slice(0, 60)}"` : "";
      return `${e.message ?? "refused"}${path ? ` (${path}${value})` : value}`;
    };
    const detail = errs.length ? errs.slice(0, 3).map(where).join("; ") : (j?.error?.message ?? res.status);
    throw new GoogleAdsError(`Google Ads: ${detail}`.slice(0, 400));
  }
  return j as T;
}

export async function googleCheck(ctx: GoogleCtx) {
  const r = await call<{ results?: { customer?: { descriptiveName?: string; currencyCode?: string } }[] }>(ctx, "googleAds:search", { query: "SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1" });
  const c = r.results?.[0]?.customer;
  return { account: c?.descriptiveName ?? ctx.customerId, currency: c?.currencyCode ?? null };
}

// ---- Accounts under the manager ----

export type GoogleBilling = "ok" | "none" | "unknown";
const ownErr = (e: unknown): never => {
  if (/explorer access|basic or standard access/i.test((e as Error).message)) throw new GoogleAdsError("Google hasn't given Topsqill Basic access yet, so it can't create accounts by itself.");
  throw e;
};

/** The manager account this account is linked to. */
export async function googleManagerOf(ctx: GoogleCtx): Promise<string | null> {
  const r = await call<{ results?: { customerManagerLink?: { managerCustomer?: string; status?: string } }[] }>(ctx, "googleAds:search", { query: "SELECT customer_manager_link.manager_customer, customer_manager_link.status FROM customer_manager_link WHERE customer_manager_link.status = 'ACTIVE'" });
  return r.results?.[0]?.customerManagerLink?.managerCustomer?.split("/")[1] ?? null;
}

/** The accounts directly under a manager (ctx points at the manager). */
export async function googleClients(ctx: GoogleCtx) {
  const r = await call<{ results?: { customerClient?: { id?: string; descriptiveName?: string; currencyCode?: string; status?: string; manager?: boolean; testAccount?: boolean } }[] }>(ctx, "googleAds:search", {
    query: "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.status, customer_client.manager, customer_client.test_account FROM customer_client WHERE customer_client.level = 1",
  });
  return (r.results ?? []).map((x) => x.customerClient ?? {}).filter((c) => c.id && !c.manager && !c.testAccount)
    .map((c) => ({ id: String(c.id), name: c.descriptiveName ?? "", currency: c.currencyCode ?? "", active: c.status === "ENABLED" }));
}

/** Whether an account is active, can pay, and has ever spent. Google doesn't say when a prepaid balance has run out. */
export async function googleClientState(ctx: GoogleCtx): Promise<{ active: boolean; billing: GoogleBilling; spentPaise: number }> {
  const [c, b] = await Promise.all([
    call<{ results?: { customer?: { status?: string }; metrics?: { costMicros?: string } }[] }>(ctx, "googleAds:search", { query: "SELECT customer.status, metrics.cost_micros FROM customer" }),
    call<{ results?: { billingSetup?: { status?: string } }[] }>(ctx, "googleAds:search", { query: "SELECT billing_setup.status FROM billing_setup" }),
  ]);
  const row = c.results?.[0];
  return { active: row?.customer?.status === "ENABLED", billing: (b.results ?? []).some((x) => x.billingSetup?.status === "APPROVED") ? "ok" : "none", spentPaise: Math.round(Number(row?.metrics?.costMicros ?? 0) / 10_000) };
}

/** Makes a new account under the manager (ctx points at the manager). Currency and time zone can never change later. */
export async function googleCreateClient(ctx: GoogleCtx, name: string): Promise<string> {
  const r = await call<{ resourceName?: string }>(ctx, ":createCustomerClient", { customerClient: { descriptiveName: name.slice(0, 100), currencyCode: "INR", timeZone: "Asia/Calcutta" } }).catch(ownErr);
  const id = (r as { resourceName?: string }).resourceName?.split("/")[1];
  if (!id) throw new GoogleAdsError("Google Ads: the account wasn't created.");
  return id;
}

export async function googleRenameClient(ctx: GoogleCtx, name: string) {
  await call(ctx, ":mutate", { operation: { update: { resourceName: `customers/${ctx.customerId}`, descriptiveName: name.slice(0, 100) }, updateMask: "descriptiveName" } });
}

export type GoogleAd = {
  name: string; finalUrl: string; dailyBudgetPaise: number;
  headlines: string[]; descriptions: string[]; keywords: string[];
  place: { lat: number | null; lng: number | null; city: string; radiusKm: number };
  extraPlaces?: { lat: number; lng: number; radiusKm: number }[];       // additional localities targeted alongside `place`
  excludePlaces?: { lat: number; lng: number; radiusKm: number }[];     // areas carved out of the targeted radius
};

/** Ad text Google accepts: no emoji or pictographs, cut at a whole word within n characters. */
export const fit = (s: string, n: number) => {
  const t = s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, " ").replace(/[^\p{L}\p{N}\p{P}\s₹$%+]/gu, " ").replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n + 1);
  const at = cut.lastIndexOf(" ");
  return (at > n * 0.6 ? cut.slice(0, at) : t.slice(0, n)).replace(/[\s,;:–-]+$/u, "").trim();
};
/** A keyword Google accepts: letters, numbers, spaces and & ' - . only, at most 10 words and 80 characters. */
export const cleanKeyword = (k: string) =>
  k.toLowerCase().replace(/[^\p{L}\p{N}\s&'.-]+/gu, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 10).join(" ").slice(0, 80).trim();
const uniq = (xs: string[]) => [...new Map(xs.filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];

export async function googleLaunch(ctx: GoogleCtx, ad: GoogleAd) {
  const c = `customers/${ctx.customerId}`;
  const headlines = uniq(ad.headlines.map((h) => fit(h, 30))).slice(0, 15);
  const descriptions = uniq(ad.descriptions.map((d) => fit(d, 90))).slice(0, 4);
  if (headlines.length < 3 || descriptions.length < 2) throw new GoogleAdsError("Google Ads: needs at least 3 headlines and 2 descriptions.");

  // Where: a circle around the property, or the city when there's no map pin.
  let place: Record<string, unknown>;
  if (ad.place.lat != null && ad.place.lng != null) {
    place = { proximity: { geoPoint: { latitudeInMicroDegrees: Math.round(ad.place.lat * 1e6), longitudeInMicroDegrees: Math.round(ad.place.lng * 1e6) }, radius: ad.place.radiusKm, radiusUnits: "KILOMETERS" } };
  } else {
    const res = await fetch(`https://googleads.googleapis.com/${ctx.version}/geoTargetConstants:suggest`, {
      method: "POST",
      headers: { authorization: `Bearer ${await accessToken(ctx)}`, "developer-token": ctx.developerToken, "content-type": "application/json", ...(ctx.loginCustomerId ? { "login-customer-id": ctx.loginCustomerId } : {}) },
      body: JSON.stringify({ locale: "en", countryCode: "IN", locationNames: { names: [ad.place.city] } }),
    });
    const j = await res.json().catch(() => ({})) as { geoTargetConstantSuggestions?: { geoTargetConstant?: { resourceName: string } }[] };
    const rn = j.geoTargetConstantSuggestions?.[0]?.geoTargetConstant?.resourceName;
    place = { location: { geoTargetConstant: rn ?? "geoTargetConstants/2356" } };   // 2356 = India
  }

  const ops: Record<string, unknown>[] = [
    { campaignBudgetOperation: { create: { resourceName: `${c}/campaignBudgets/-1`, name: `${ad.name} budget ${Date.now()}`.slice(0, 250), amountMicros: String(Math.max(ad.dailyBudgetPaise, 10000) * 10_000), deliveryMethod: "STANDARD", explicitlyShared: false } } },
    { campaignOperation: { create: {
      resourceName: `${c}/campaigns/-2`, name: `${ad.name} ${Date.now()}`.slice(0, 250), status: "PAUSED", advertisingChannelType: "SEARCH",
      campaignBudget: `${c}/campaignBudgets/-1`, targetSpend: {},
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false },
      geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE_OR_INTEREST" },
      containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
    } } },
    { campaignCriterionOperation: { create: { campaign: `${c}/campaigns/-2`, ...place } } },
    // Extra localities targeted alongside the primary point, and areas carved out of it
    // (Google Ads takes each location as its own campaign criterion, unlike Meta's single geo_locations object).
    ...(ad.extraPlaces ?? []).slice(0, 8).map((p) => ({ campaignCriterionOperation: { create: { campaign: `${c}/campaigns/-2`,
      proximity: { geoPoint: { latitudeInMicroDegrees: Math.round(p.lat * 1e6), longitudeInMicroDegrees: Math.round(p.lng * 1e6) }, radius: Math.min(Math.max(p.radiusKm, 1), 50), radiusUnits: "KILOMETERS" } } } })),
    // Excluded areas aren't sent: Google refuses a radius on a negative criterion (it only excludes named
    // locations), so on Search and YouTube they're ignored and the targeted circles alone decide reach.
    { campaignCriterionOperation: { create: { campaign: `${c}/campaigns/-2`, language: { languageConstant: "languageConstants/1000" } } } },
    { adGroupOperation: { create: { resourceName: `${c}/adGroups/-3`, name: "Property", campaign: `${c}/campaigns/-2`, status: "ENABLED", type: "SEARCH_STANDARD" } } },
    ...uniq(ad.keywords.map(cleanKeyword).filter((k) => k.length >= 2)).slice(0, 20).map((text) => ({
      adGroupCriterionOperation: { create: { adGroup: `${c}/adGroups/-3`, status: "ENABLED", keyword: { text, matchType: "PHRASE" } } },
    })),
    { adGroupAdOperation: { create: { adGroup: `${c}/adGroups/-3`, status: "ENABLED", ad: {
      finalUrls: [ad.finalUrl],
      responsiveSearchAd: { headlines: headlines.map((text) => ({ text })), descriptions: descriptions.map((text) => ({ text })) },
    } } } },
  ];
  const r = await call<{ mutateOperationResponses?: Record<string, { resourceName?: string }>[] }>(ctx, "googleAds:mutate", { mutateOperations: ops });
  const campaign = r.mutateOperationResponses?.map((x) => x.campaignResult?.resourceName).find(Boolean);
  const budget = r.mutateOperationResponses?.map((x) => x.campaignBudgetResult?.resourceName).find(Boolean);
  if (!campaign) throw new GoogleAdsError("Google Ads: the campaign wasn't created.");
  await googleSetStatus(ctx, campaign, true);
  return { campaignId: campaign, budgetId: budget ?? "" };
}

/** The Google location id for a city in India (India itself when the city isn't found). */
async function cityTarget(ctx: GoogleCtx, city: string) {
  const res = await fetch(`https://googleads.googleapis.com/${ctx.version}/geoTargetConstants:suggest`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken(ctx)}`, "developer-token": ctx.developerToken, "content-type": "application/json", ...(ctx.loginCustomerId ? { "login-customer-id": ctx.loginCustomerId } : {}) },
    body: JSON.stringify({ locale: "en", countryCode: "IN", locationNames: { names: [city] } }),
  });
  const j = await res.json().catch(() => ({})) as { geoTargetConstantSuggestions?: { geoTargetConstant?: { resourceName: string } }[] };
  return j.geoTargetConstantSuggestions?.[0]?.geoTargetConstant?.resourceName ?? "geoTargetConstants/2356";   // 2356 = India
}

export type YouTubeAd = {
  name: string; finalUrl: string; dailyBudgetPaise: number;
  youtubeVideoId: string; businessName: string;
  headlines: string[]; longHeadlines: string[]; descriptions: string[];
  /** Square JPEG (1:1, at least 144px, under 150 KB): Google requires a logo on every Demand Gen ad. */
  logoJpeg: Buffer;
  /** Cities the ads show in (the property's city, plus any extra localities' cities). */
  cities: string[];
};

/** Google's limits for a Demand Gen video ad. */
export const YT_LIMITS = { headline: 40, longHeadline: 90, description: 90, businessName: 25, count: 5 } as const;
/** Google's own floor for a Demand Gen daily budget is about US$5 a day; ₹500 keeps clear of it. */
export const YT_MIN_DAILY_PAISE = 50_000;

/** Builds the Demand Gen operations (pure, so it can be tested without Google). */
export function youtubeOps(customerId: string, ad: YouTubeAd, locations: string[]) {
  const c = `customers/${customerId}`;
  const L = YT_LIMITS;
  const headlines = uniq(ad.headlines.map((h) => fit(h, L.headline))).slice(0, L.count);
  const longHeadlines = uniq(ad.longHeadlines.map((h) => fit(h, L.longHeadline))).slice(0, L.count);
  const descriptions = uniq(ad.descriptions.map((d) => fit(d, L.description))).slice(0, L.count);
  if (!headlines.length || !longHeadlines.length || !descriptions.length) throw new GoogleAdsError("YouTube ads need a headline, a long headline and a description.");
  if (!/^[\w-]{11}$/.test(ad.youtubeVideoId)) throw new GoogleAdsError("That isn't a YouTube video link.");
  const t = Date.now();
  return [
    // A Demand Gen campaign can't share its budget.
    { campaignBudgetOperation: { create: { resourceName: `${c}/campaignBudgets/-1`, name: `${ad.name} YouTube budget ${t}`.slice(0, 250), amountMicros: String(Math.max(ad.dailyBudgetPaise, YT_MIN_DAILY_PAISE) * 10_000), deliveryMethod: "STANDARD", explicitlyShared: false } } },
    { campaignOperation: { create: {
      resourceName: `${c}/campaigns/-2`, name: `${ad.name} · YouTube ${t}`.slice(0, 250), status: "PAUSED", advertisingChannelType: "DEMAND_GEN",
      campaignBudget: `${c}/campaignBudgets/-1`, targetSpend: {},          // as many clicks as the budget allows
      containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
    } } },
    // Demand Gen sets location and language on the ad group, and this one only shows on YouTube.
    { adGroupOperation: { create: {
      resourceName: `${c}/adGroups/-3`, name: "YouTube", campaign: `${c}/campaigns/-2`, status: "ENABLED",
      demandGenAdGroupSettings: { channelControls: { selectedChannels: { youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: false, gmail: false, display: false, maps: false } } },
    } } },
    ...[...new Set(locations)].slice(0, 10).map((geo) => ({ adGroupCriterionOperation: { create: { adGroup: `${c}/adGroups/-3`, location: { geoTargetConstant: geo } } } })),
    { adGroupCriterionOperation: { create: { adGroup: `${c}/adGroups/-3`, language: { languageConstant: "languageConstants/1000" } } } },
    { assetOperation: { create: { resourceName: `${c}/assets/-4`, name: `${ad.name} video ${t}`.slice(0, 120), youtubeVideoAsset: { youtubeVideoId: ad.youtubeVideoId } } } },
    { assetOperation: { create: { resourceName: `${c}/assets/-5`, name: `${ad.name} logo ${t}`.slice(0, 120), type: "IMAGE", imageAsset: { data: ad.logoJpeg.toString("base64") } } } },
    { adGroupAdOperation: { create: { adGroup: `${c}/adGroups/-3`, status: "ENABLED", ad: {
      name: fit(ad.name, 200), finalUrls: [ad.finalUrl],
      demandGenVideoResponsiveAd: {
        headlines: headlines.map((text) => ({ text })), longHeadlines: longHeadlines.map((text) => ({ text })), descriptions: descriptions.map((text) => ({ text })),
        videos: [{ asset: `${c}/assets/-4` }], logoImages: [{ asset: `${c}/assets/-5` }],
        businessName: { text: fit(ad.businessName, L.businessName) || "Topsqill" },
      },
    } } } },
  ];
}

/**
 * YouTube ads on Topsqill's own Google Ads account: a Demand Gen campaign limited to YouTube (videos,
 * Shorts and the YouTube feed) playing the member's YouTube video, in the property's city. Created in
 * one request, so it all exists or none of it does; then switched on.
 */
export async function youtubeLaunch(ctx: GoogleCtx, ad: YouTubeAd) {
  const locations = await Promise.all((ad.cities.length ? ad.cities : ["India"]).slice(0, 5).map((city) => cityTarget(ctx, city)));
  const r = await call<{ mutateOperationResponses?: Record<string, { resourceName?: string }>[] }>(ctx, "googleAds:mutate", { mutateOperations: youtubeOps(ctx.customerId, ad, locations) });
  const campaign = r.mutateOperationResponses?.map((x) => x.campaignResult?.resourceName).find(Boolean);
  const budget = r.mutateOperationResponses?.map((x) => x.campaignBudgetResult?.resourceName).find(Boolean);
  if (!campaign) throw new GoogleAdsError("Google Ads: the YouTube campaign wasn't created.");
  await googleSetStatus(ctx, campaign, true);
  return { campaignId: campaign, budgetId: budget ?? "" };
}

export async function googleSetStatus(ctx: GoogleCtx, campaignResource: string, on: boolean) {
  await call(ctx, "googleAds:mutate", { mutateOperations: [{ campaignOperation: { update: { resourceName: campaignResource, status: on ? "ENABLED" : "PAUSED" }, updateMask: "status" } }] });
}

/** Changes the campaign budget's daily amount - used by the opt-in budget reallocator. */
export async function googleSetBudget(ctx: GoogleCtx, budgetResource: string, dailyBudgetPaise: number) {
  await call(ctx, "googleAds:mutate", { mutateOperations: [{ campaignBudgetOperation: {
    update: { resourceName: budgetResource, amountMicros: String(Math.max(Math.round(dailyBudgetPaise), 10000) * 10_000) }, updateMask: "amountMicros",
  } }] });
}

export async function googleStats(ctx: GoogleCtx, campaignResource: string) {
  const r = await call<{ results?: { metrics?: { costMicros?: string; clicks?: string; impressions?: string; conversions?: number } }[] }>(ctx, "googleAds:search", {
    query: `SELECT metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM campaign WHERE campaign.resource_name = '${campaignResource.replace(/'/g, "")}'`,
  });
  const m = r.results?.[0]?.metrics ?? {};
  return { spendPaise: Math.round(Number(m.costMicros ?? 0) / 10_000), clicks: Number(m.clicks ?? 0), impressions: Number(m.impressions ?? 0), leads: Math.round(Number(m.conversions ?? 0)) };
}

/** Results per day between two dates (YYYY-MM-DD, inclusive). Google has no reach for search. */
export async function googleDaily(ctx: GoogleCtx, campaignResource: string, since: string, until: string) {
  const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!ok(since) || !ok(until)) throw new Error("Bad date range.");
  const r = await call<{ results?: { segments?: { date?: string }; metrics?: { costMicros?: string; clicks?: string; impressions?: string; conversions?: number } }[] }>(ctx, "googleAds:search", {
    query: `SELECT segments.date, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM campaign WHERE campaign.resource_name = '${campaignResource.replace(/'/g, "")}' AND segments.date BETWEEN '${since}' AND '${until}'`,
  });
  return (r.results ?? []).filter((x) => x.segments?.date).map((x) => ({
    day: x.segments!.date!, spendPaise: Math.round(Number(x.metrics?.costMicros ?? 0) / 10_000), impressions: Number(x.metrics?.impressions ?? 0),
    reach: null, clicks: Number(x.metrics?.clicks ?? 0), leads: Math.round(Number(x.metrics?.conversions ?? 0)),
  }));
}

/** All-time results by device (mobile, desktop, tablet). */
export async function googleBreakdowns(ctx: GoogleCtx, campaignResource: string) {
  const r = await call<{ results?: { segments?: { device?: string }; metrics?: { costMicros?: string; clicks?: string; impressions?: string; conversions?: number } }[] }>(ctx, "googleAds:search", {
    query: `SELECT segments.device, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM campaign WHERE campaign.resource_name = '${campaignResource.replace(/'/g, "")}'`,
  });
  return (r.results ?? []).map((x) => ({
    dimension: "device" as const, value: String(x.segments?.device ?? "UNKNOWN").toLowerCase().slice(0, 120),
    spendPaise: Math.round(Number(x.metrics?.costMicros ?? 0) / 10_000), impressions: Number(x.metrics?.impressions ?? 0),
    clicks: Number(x.metrics?.clicks ?? 0), leads: Math.round(Number(x.metrics?.conversions ?? 0)),
  }));
}
