import { randomUUID } from "node:crypto";
import { effectiveAdvanced } from "../campaigns/advanced";
import type { Pool } from "pg";
import { inTx, queryOn, type Q } from "./db";
import { ledger, rupees } from "./ledger";
import { loadAds, type AdsSettings } from "./settings";
import { AudiencesService } from "./audiences.service";
import { flushConversions } from "./conversions";
import { adsSecret } from "./secrets";
import { metaCtx, deliveryCtx, launchTarget, refreshMetaAccounts } from "./meta-accounts";
import { metaLaunch, metaCleanupPartial, metaSetStatus, metaUpdateAdText, metaSetBudget, metaUpdateAdset, metaStats, metaAdStates, metaDaily, metaBreakdowns, type DailyInsight, type BreakdownInsight } from "./meta";
import { metaReadBack, compareMeta, type CheckRow } from "./meta-check";
import { runAutopilot, logChange, restoreOnMeta, versionToPause, linkedinBidStep, budgetShift } from "./autopilot";
import { adviceFor } from "./advice";
import { ctaType } from "./buttons";
import { metaFields, creativeFeatures } from "../campaigns/advanced";
import { squareLogo, youtubeThumb } from "./youtube";
import { ensureCampaignVideo, checkUploadedVideo } from "./youtube-video";
import { linkedinAudienceCount, linkedinSetTargeting, linkedinLaunch, linkedinSetStatus, linkedinSetBudget, linkedinSetBid, linkedinSetCreative, linkedinCreatives, linkedinCreativeStats, linkedinStats, linkedinDaily, linkedinGeo, LI_MIN_DAILY_PAISE, type LinkedInCtx } from "./linkedin";
import { cleanAudience, isNarrowed, widerAudience, describeAudience, AUDIENCE_TARGET, type LinkedInAudience } from "./linkedin-audience";
import { YT_MIN_DAILY_PAISE, youtubeLaunch, googleLaunch, googleSetStatus, googleSetBudget, googleStats, googleDaily, googleBreakdowns, type GoogleCtx } from "./google";

/**
 * Runs managed campaigns on Topsqill's ad accounts: launch, pause, resume,
 * end, and the regular sync that brings spend back, charges the member's
 * wallet, and stops a campaign when its days or budget run out. Shared by
 * the API (launch on approval, member's buttons) and the worker (sync).
 */
export type Platform = "meta" | "google" | "youtube" | "linkedin";
/** Google Search and YouTube both run on Topsqill's Google Ads account. */
export const onGoogleAds = (p: string) => p === "google" || p === "youtube";
export type Notify = (n: { userId: string; title: string; body?: string; targetType: string; targetId: string }) => Promise<unknown>;

export { metaCtx };
export async function googleCtx(s: AdsSettings): Promise<GoogleCtx | null> {
  const [dev, oauthRaw] = await Promise.all([adsSecret("google-ads-developer-token"), adsSecret("google-ads-oauth")]);
  if (!dev || !oauthRaw || !s.google.customerId) return null;
  try {
    const oauth = JSON.parse(oauthRaw);
    if (!oauth.client_id || !oauth.client_secret || !oauth.refresh_token) return null;
    return { version: s.google.apiVersion, customerId: s.google.customerId, loginCustomerId: s.google.loginCustomerId || undefined, developerToken: dev, oauth };
  } catch { return null; }
}

export async function linkedinCtx(s: AdsSettings): Promise<LinkedInCtx | null> {
  const raw = await adsSecret("linkedin-ads-oauth");
  if (!raw || !s.linkedin.adAccountId || !s.linkedin.organizationId) return null;
  try {
    const oauth = JSON.parse(raw);
    if (!oauth.client_id || !oauth.client_secret || !oauth.refresh_token) return null;
    return { version: s.linkedin.apiVersion, adAccountId: s.linkedin.adAccountId, organizationId: s.linkedin.organizationId, currency: s.linkedin.currency, maxCpcInr: s.linkedin.maxCpcInr, oauth };
  } catch { return null; }
}

/** Which platforms can take campaigns right now (credentials and ids are all set). */
export async function readyPlatforms(q: Q) {
  const s = await loadAds(q);
  const [m, g, li] = await Promise.all([metaCtx(s), googleCtx(s), linkedinCtx(s)]);
  return { settings: s, meta: !!m, google: !!g, linkedin: !!li };
}

type CampaignRow = Record<string, any>;
const webUrl = () => (process.env.WEB_URL ?? "https://topsqill.tech").replace(/\/$/, "");

/** How a budget is split: Meta brings most property leads; Search and YouTube take smaller, equal slices. */
const WEIGHT: Record<Platform, number> = { meta: 7, google: 3, youtube: 3, linkedin: 3 };
export function platformShare(platforms: string[], p: Platform) {
  const chosen = platforms.filter((x): x is Platform => x in WEIGHT);
  const sum = chosen.reduce((a, x) => a + WEIGHT[x], 0);
  return sum && chosen.includes(p) ? WEIGHT[p] / sum : 0;
}
/** YouTube's daily rupees for a budget split across these platforms. */
export const youtubeDailyInr = (platforms: string[], budgetInr: number, days: number) => Math.floor((budgetInr * platformShare(platforms, "youtube")) / Math.max(days, 1));

/** Creates the campaign on each chosen platform that isn't live yet. One platform failing never stops the others. */
export async function launchCampaign(pool: Pool, campaignId: string, notify?: Notify) {
  const q = queryOn(pool);
  const s = await loadAds(q);
  const [c] = await q<CampaignRow>("select * from campaigns where id = $1", [campaignId]);
  if (!c) throw new Error("Campaign not found.");
  const [l] = c.listing_id ? await q<CampaignRow>("select * from listings where id = $1", [c.listing_id]) : [null];
  if (c.listing_id && !l) throw new Error("The campaign's listing is gone.");
  // Which business it's for decides how the ad behaves: property ads (housing category, buying-timeline
  // question, property keywords) only for a real estate business; any other business gets its own wording.
  const [biz] = c.business_id ? await q<CampaignRow>("select name, industry_id from businesses where id = $1", [c.business_id]) : [null];
  const property = !!l || !biz || String(biz.industry_id ?? "").startsWith("real_estate_");
  const mediaIds: string[] = c.media_ids?.length ? c.media_ids : l ? [l.cover_media_id].filter(Boolean) : [];
  const media = mediaIds.length ? await q<{ id: string; kind: string; variants: Record<string, string> }>("select id, kind, variants from media where id = any($1) and status = 'ready'", [mediaIds]) : [];
  const base = await publicBaseUrl();
  const url = (v?: string) => (!v ? null : v.startsWith("http") ? v : `${base}/${v}`);
  const byId = new Map(media.map((m) => [m.id, m]));
  const ordered = mediaIds.map((id) => byId.get(id)).filter(Boolean) as typeof media;
  // The resizer skips a size larger than the original (never upscales), so a
  // photo under 1280px wide - most phone photos - has no "large" or "full"
  // variant. Fall through to whatever size exists rather than treating that
  // as no photo at all.
  const pictures = ordered.filter((m) => m.kind === "image")
    .map((m) => url(m.variants.full_jpeg ?? m.variants.large_jpeg ?? m.variants.card_jpeg ?? m.variants.thumb_jpeg ?? m.variants.original))
    .filter(Boolean) as string[];
  const videoRow = ordered.find((m) => m.kind === "video" && m.variants.mp4);
  if (!pictures.length && !videoRow) throw new Error("Pick at least one photo or a video for the ads.");

  const cr = (c.creatives ?? {}) as Record<string, any>;
  const days = Math.max(Number(c.days) || 15, 1);
  const budgetPaise = Number(c.budget_inr) * 100;
  const endsAt = c.ends_at ? new Date(c.ends_at) : new Date(Date.now() + days * 86_400_000);
  const platforms: Platform[] = (c.platforms ?? []).filter((p: string) => p === "meta" || p === "google" || p === "youtube" || p === "linkedin");
  // How the budget is split: Meta brings most property leads; Search and YouTube take smaller, equal slices.
  const share = (p: Platform) => platformShare(platforms, p);
  const bhk = l?.bhk ? `${l.bhk} BHK` : "";
  // A listing has a pinned address to target around; a creative/video campaign only has a city.
  const place = l ? { lat: l.lat ?? null, lng: l.lng ?? null, city: l.city } : { lat: null, lng: null, city: c.city || "India" };
  // Extra localities to target besides the primary point, and areas to exclude - set on any campaign kind.
  const extraPlaces = (c.extra_places ?? []) as { label: string; lat: number; lng: number; radiusKm: number }[];
  const excludePlaces = (c.exclude_places ?? []) as { label: string; lat: number; lng: number; radiusKm: number }[];
  const results: { platform: Platform; status: "live" | "failed"; error?: string }[] = [];

  for (const platform of platforms) {
    const [live] = await q("select id from campaign_deliveries where campaign_id = $1 and platform = $2 and status = 'live'", [campaignId, platform]);
    if (live) { results.push({ platform, status: "live" }); continue; }
    const daily = Math.round((budgetPaise * share(platform)) / days);
    const deliveryId = randomUUID();
    await q("insert into campaign_deliveries (id, campaign_id, platform, budget_inr, status) values ($1,$2,$3,$4,'pending')", [deliveryId, campaignId, platform, Math.round((budgetPaise * share(platform)) / 100)]);
    const link = l
      ? `${webUrl()}/listings/${l.id}?ad=${campaignId}&utm_source=${platform}&utm_medium=paid&utm_campaign=tsq_${campaignId}`
      : c.business_listing_id
        // Built at launch, so it always follows the site's current address.
        ? `${webUrl()}/business-listings/${c.business_listing_id}?ad=${campaignId}&utm_source=${platform}&utm_medium=paid&utm_campaign=tsq_${campaignId}`
        : siteLink(c.link)
          ? `${siteLink(c.link)}${c.link?.includes("?") ? "&" : "?"}ad=${campaignId}&utm_source=${platform}&utm_medium=paid&utm_campaign=tsq_${campaignId}`
          // No page of its own: the ad page, which anyone can open and enquire from without signing in.
          : `${webUrl()}/ad/${campaignId}?ad=${campaignId}&utm_source=${platform}&utm_medium=paid&utm_campaign=tsq_${campaignId}`;
    try {
      if (platform === "meta") {
        const base = await metaCtx(s);
        if (!base) throw new Error("Meta isn't set up (Admin → Ads).");
        // The business's own ad account and Page; written down first, so everything later uses the same ones.
        const ctx = await launchTarget(q, base, c as { business_id?: string | null; owner_id: string }, notify);
        const own = ctx.adAccountId !== base.adAccountId;
        await q("update campaign_deliveries set meta_ad_account_id = $2, meta_page_id = $3 where id = $1", [deliveryId, own ? ctx.adAccountId : null, own ? ctx.pageId : null]);
        const audienceIds = await AudiencesService.forCampaign(q, c.owner_id, c.advanced?.audiences, s.meta.housingCategory && property, ctx);
        const ids = await metaLaunch(ctx, {
          name: c.name, link, privacyUrl: `${webUrl()}/privacy`, purpose: l?.purpose ?? "sale", property, businessName: biz?.name ?? undefined,
          // Campaign names are internal ("… (copy)", "… | Store visits"), so the ad never shows one: an
          // empty text falls back to the headline (or the listing's title).
          headline: (cr.headlines?.find((x: string) => x?.trim()) ?? (l ? `${bhk} in ${l.locality}` : adName(c.name))).slice(0, 60),
          primaryText: (cr.primaryTexts?.find((x: string) => x?.trim()) ?? (l ? l.title : cr.headlines?.find((x: string) => x?.trim()) ?? adName(c.name))).slice(0, 500),
          description: (l ? `${l.locality}, ${l.city}` : c.city || "").slice(0, 60),
          pictures, video: videoRow ? { url: url(videoRow.variants.mp4)!, thumbnail: pictures[0] ?? "" } : null,
          place: { ...place, radiusKm: s.meta.radiusKm }, extraPlaces, excludePlaces, dailyBudgetPaise: daily, endsAt, ctaLabel: cr.cta, advanced: effectiveAdvanced(c.advanced, c.goal),
          totalBudgetPaise: Math.round(budgetPaise * share(platform)),
          // Text versions run as separate ads unless the member turned them off: 3 by default, up to 5 when chosen.
          variants: c.advanced?.textVariants === false ? [] : textVersions(cr).slice(1, c.advanced?.textVariants ? 5 : 3), audienceIds,
        }, async (partial) => { await q("update campaign_deliveries set external = $2 where id = $1", [deliveryId, JSON.stringify(partial)]); });
        await q("update campaign_deliveries set status = 'live', external = $2, external_campaign_id = $3, daily_budget_paise = $4, synced_at = now(), error = null where id = $1", [deliveryId, JSON.stringify(ids), ids.campaignId, daily]);
        // Keep what Meta was actually asked for, so the summary never changes if goal rules change later.
        await q(`update campaigns set advanced = coalesce(advanced, '{}'::jsonb) || jsonb_build_object('objective', $2::text)
                  where id = $1 and (advanced is null or advanced->>'objective' is null)`, [campaignId, effectiveAdvanced(c.advanced, c.goal).objective]);
      } else if (platform === "linkedin") {
        const ctx = await linkedinCtx(s);
        if (!ctx) throw new Error("LinkedIn ads aren't set up (Admin → Ads).");
        if (!pictures.length) throw new Error("LinkedIn ads need a photo.");
        const g = cr.linkedinAd ?? {};
        const placeNames = [place.city, ...extraPlaces.map((p) => p.label.split(",").pop()?.trim() ?? "")].filter(Boolean);
        const locations = (await Promise.all([...new Set(placeNames)].slice(0, 5).map((n) => linkedinGeo(ctx, n).catch(() => null)))).filter((x): x is string => !!x);
        if (!locations.length) { const india = await linkedinGeo(ctx, "India").catch(() => null); if (india) locations.push(india); }
        if (!locations.length) throw new Error("LinkedIn didn't recognise the city to show the ads in.");
        // Professional targeting, checked with LinkedIn first: too few people in the city → widen it.
        let audience: LinkedInAudience | null = cr.linkedinAudience ? cleanAudience(cr.linkedinAudience) : null;
        const dropped: string[] = [];
        for (let i = 0; i < 3 && isNarrowed(audience); i++) {
          const n = await linkedinAudienceCount(ctx, locations, audience);
          if (n === null || n >= AUDIENCE_TARGET) break;
          const w = widerAudience(audience!);
          if (!w) break;
          audience = w.audience; dropped.push(w.dropped);
        }
        if (!isNarrowed(audience)) audience = null;
        const reach = await linkedinAudienceCount(ctx, locations, audience);
        if (dropped.length) {
          await logChange(q, campaignId, "audience_widened", `LinkedIn: too few people matched in ${place.city || "the area"}, so ${dropped.join(" and ")} targeting was dropped before launch. Now: ${describeAudience(audience)}${reach ? ` (about ${reach.toLocaleString("en-IN")} people)` : ""}.`, { platform: "linkedin", dropped }).catch(() => null);
        }
        const ids = await linkedinLaunch(ctx, {
          audience,
          name: c.name, finalUrl: link, dailyBudgetPaise: daily, startsAt: c.advanced?.startDate ? new Date(c.advanced.startDate) : undefined,
          headline: g.headline || (cr.headlines ?? [])[0] || (l ? `${bhk} in ${l.locality}` : adName(c.name)),
          commentary: g.commentary || (cr.primaryTexts ?? [])[0] || (l ? `See photos, price and location of this ${bhk} ${l.kind} in ${l.locality}.` : c.name),
          imageUrl: pictures[0], locations,
          versions: textVersions(cr).map((v) => ({ headline: v.headline, commentary: v.primaryText })),
        });
        await q("update campaign_deliveries set status = 'live', external = $2, external_campaign_id = $3, daily_budget_paise = $4, synced_at = now(), error = null where id = $1",
          [deliveryId, JSON.stringify({ ...ids, audience, locations, reach }), ids.campaignId, daily]);
      } else if (platform === "youtube") {
        const ctx = await googleCtx(s);
        if (!ctx) throw new Error("Google Ads isn't set up (Admin → Ads): YouTube ads run through it.");
        // A member's own video goes onto Topsqill's channel first (once), then must be processed and not private.
        if (!c.youtube_video_id) c.youtube_video_id = await ensureCampaignVideo(q, campaignId);
        await checkUploadedVideo(c);
        const g = cr.youtubeAd ?? {};
        const first = (xs?: string[]) => (xs ?? []).find((x) => x?.trim()) ?? "";
        const where = l ? `${l.locality}, ${l.city}` : c.city || "";
        const logoJpeg = await squareLogo([...pictures, youtubeThumb(c.youtube_video_id)]);
        const ids = await youtubeLaunch(ctx, {
          name: c.name, finalUrl: link, dailyBudgetPaise: daily, youtubeVideoId: c.youtube_video_id,
          businessName: biz?.name ?? "Topsqill",
          headlines: [...(g.headlines ?? []), ...(cr.headlines ?? []), l ? `${bhk} in ${l.locality}` : adName(c.name), "Book a Site Visit"].filter(Boolean),
          longHeadlines: [...(g.longHeadlines ?? []), first(cr.headlines) && where ? `${first(cr.headlines)} · ${where}` : "", l ? l.title : adName(c.name)].filter(Boolean),
          descriptions: [...(g.descriptions ?? []), ...(cr.primaryTexts ?? []), l ? `See photos, price and location of this ${bhk} ${l.kind} in ${l.locality}.` : "Get in touch today."].filter(Boolean),
          logoJpeg,
          cities: [place.city, ...extraPlaces.map((p) => p.label.split(",").pop()?.trim() ?? "")].filter(Boolean),
        });
        await q("update campaign_deliveries set status = 'live', external = $2, external_campaign_id = $3, daily_budget_paise = $4, synced_at = now(), error = null where id = $1", [deliveryId, JSON.stringify(ids), ids.campaignId, daily]);
      } else {
        const ctx = await googleCtx(s);
        if (!ctx) throw new Error("Google Ads isn't set up (Admin → Ads).");
        const g = cr.googleAd ?? {};
        const rent = l?.purpose === "rent";
        const ids = await googleLaunch(ctx, {
          name: c.name, finalUrl: link, dailyBudgetPaise: daily, place: { ...place, radiusKm: s.google.radiusKm }, extraPlaces, excludePlaces,
          headlines: l
            ? [...(g.headlines ?? []), `${bhk} in ${l.locality}`, rent ? `${bhk} for Rent ${l.locality}` : `${bhk} Flat for Sale`, `Verified Listing, ${l.city}`, "Book a Site Visit Today", l.possession ?? ""]
            : isSellerAd(c)
              ? [...(g.headlines ?? []), c.name, `Sell Your Flat in ${c.city || "Your City"}`, "Get a Free Callback"]
              : [...(g.headlines ?? []), c.name, `See it in ${c.city || "your city"}`, "Learn More Today"],
          descriptions: l
            ? [...(g.descriptions ?? []), `${bhk} ${l.kind} in ${l.locality}, ${l.city}. See photos, price and location now.`, "Talk to the owner or agent directly. Free site visit."]
            : [...(g.descriptions ?? []), cr.primaryTexts?.[0] ?? c.name, "Get in touch today."],
          keywords: l ? keywordsFor(l) : keywordsForCreative(c, property),
        });
        await q("update campaign_deliveries set status = 'live', external = $2, external_campaign_id = $3, daily_budget_paise = $4, synced_at = now(), error = null where id = $1", [deliveryId, JSON.stringify(ids), ids.campaignId, daily]);
        if (excludePlaces.length) {
          await logChange(q, campaignId, "note", `Google Search: the ${excludePlaces.length === 1 ? "excluded area wasn't" : `${excludePlaces.length} excluded areas weren't`} applied, because Google can only exclude named places, not a circle. Facebook and Instagram still leave ${excludePlaces.length === 1 ? "it" : "them"} out.`, { platform: "google" }).catch(() => null);
        }
      }
      results.push({ platform, status: "live" });
    } catch (e) {
      const msg = (e as Error).message.slice(0, 300);
      if (platform === "meta") {
        // Don't leave a half-built campaign and a stray lead form on Meta: every retry would add another.
        const [d] = await q<CampaignRow>("select external, meta_ad_account_id, meta_page_id from campaign_deliveries where id = $1", [deliveryId]);
        const ctx = await deliveryCtx(s, d ?? {});
        if (ctx) await metaCleanupPartial(ctx, d?.external);
      }
      await q("update campaign_deliveries set status = 'failed', error = $2 where id = $1", [deliveryId, msg]);
      results.push({ platform, status: "failed", error: msg });
    }
  }
  if (results.some((r) => r.status === "live")) {
    await q(`update campaigns set status = 'active', launched_at = coalesce(launched_at, now()), ends_at = coalesce(ends_at, $2), updated_at = now() where id = $1`, [campaignId, endsAt]);
  }
  return results;
}

function keywordsFor(l: CampaignRow) {
  const bhk = l.bhk ? `${l.bhk} bhk` : "";
  const kind = String(l.kind ?? "flat").toLowerCase();
  const loc = String(l.locality ?? "").toLowerCase(), city = String(l.city ?? "").toLowerCase();
  const verb = l.purpose === "rent" ? "for rent" : "for sale";
  return [
    `${bhk} ${loc}`, `${bhk} flat ${verb} in ${loc}`, `${bhk} ${kind} ${loc} ${city}`, `flat ${verb} in ${loc}`,
    `${kind} ${verb} ${loc}`, `property in ${loc}`, `${bhk} ${verb} ${city}`, `${loc} ${city} ${kind}`,
    l.purpose === "rent" ? `house for rent ${loc}` : `buy ${bhk} ${loc}`,
  ].map((k) => k.replace(/\s+/g, " ").trim()).filter((k) => k.split(" ").length >= 2);
}

/** Generic keywords for a listing-less (creative/video) campaign: just the city and goal, since there's no address or price to key off. */
/** A campaign's saved page link, moved onto the site's current address when it pointed at an old Topsqill host. */
export function siteLink(link?: string | null) {
  if (!link) return "";
  try {
    const u = new URL(link);
    if (/(^|\.)topsqill[\w-]*\.vercel\.app$|(^|\.)topsqill\.(ai|tech)$/i.test(u.hostname)) return `${webUrl()}${u.pathname}${u.search}`.replace(/\/$/, "");
    return link;
  } catch { return link; }
}

/** A property ad looking for owners who want to sell, not for buyers: its searches are different. */
export function isSellerAd(c: CampaignRow) {
  const cr = c.creatives ?? {};
  return /\b(sell|seller|sellers|selling|resale)\b/i.test([c.name, ...(cr.headlines ?? []), ...(cr.primaryTexts ?? [])].join(" "));
}

export function keywordsForCreative(c: CampaignRow, property = true) {
  const city = String(c.city ?? "").toLowerCase();
  const goal = String(c.goal ?? "").toLowerCase();
  // A business listing's name ("Black Forest Celebration Cake (1.5 kg)") minus sizes and brackets.
  const what = String(c.name ?? "").split("|")[0].replace(/\(.*?\)/g, "").toLowerCase().trim();
  if (property && isSellerAd(c)) {
    return [`sell flat in ${city}`, `sell my flat ${city}`, `sell property in ${city}`, `sell apartment ${city}`, `flat resale ${city}`]
      .map((k) => k.replace(/\s+/g, " ").trim());
  }
  const words = property
    ? [`property in ${city}`, `real estate ${city}`, `homes in ${city}`, goal]
    : [`${what} ${city}`, `${what} near me`, `best ${what} in ${city}`, what];
  return words.map((k) => k.replace(/\s+/g, " ").trim()).filter((k) => k.split(" ").length >= 2);
}

/**
 * Headline/text pairs for "text versions": up to 5 ads, pairing the member's headlines and texts in
 * order (cycling the shorter list). The first pair is the main ad, exactly as without versions.
 */
export function textVersions(cr: Record<string, any>) {
  const hs = ((cr.headlines ?? []) as string[]).filter(Boolean).map((h) => h.slice(0, 60));
  const ts = ((cr.primaryTexts ?? []) as string[]).filter(Boolean).map((t) => t.slice(0, 500));
  if (!hs.length || !ts.length) return [];
  const n = Math.min(5, Math.max(hs.length, ts.length));
  const seen = new Set<string>();
  const out: { headline: string; primaryText: string }[] = [];
  for (let i = 0; i < n; i++) {
    const v = { headline: hs[i % hs.length], primaryText: ts[i % ts.length] };
    const k = `${v.headline}\u0000${v.primaryText}`;
    if (!seen.has(k)) { seen.add(k); out.push(v); }
  }
  return out;
}

async function publicBaseUrl() {
  const { publicBase } = await import("../media/storage");
  return publicBase();
}

/** Pauses or resumes the campaign on every platform it's live on. */
export async function setLive(pool: Pool, campaignId: string, on: boolean) {
  const q = queryOn(pool);
  const s = await loadAds(q);
  const ds = await q<CampaignRow>("select * from campaign_deliveries where campaign_id = $1 and status in ('live','paused') and external_campaign_id is not null", [campaignId]);
  const errors: string[] = [];
  for (const d of ds) {
    try {
      if (d.platform === "meta") { const ctx = await deliveryCtx(s, d); if (ctx) await metaSetStatus(ctx, d.external_campaign_id, on); }
      if (onGoogleAds(d.platform)) { const ctx = await googleCtx(s); if (ctx) await googleSetStatus(ctx, d.external_campaign_id, on); }
      if (d.platform === "linkedin") { const ctx = await linkedinCtx(s); if (ctx) await linkedinSetStatus(ctx, d.external_campaign_id, on); }
      await q("update campaign_deliveries set status = $2 where id = $1", [d.id, on ? "live" : "paused"]);
    } catch (e) { errors.push(`${d.platform}: ${(e as Error).message}`); }
  }
  return { errors };
}

const DAY = 86_400_000;
type LiveDelivery = { id: string; platform: string; budgetInr: number; spendPaise: number };

/**
 * What adding money and/or days to a running campaign does to each platform: the extra money is
 * split in the same proportion as the current budgets, and each platform's daily budget becomes
 * what it has left over the days left. Throws a member-facing message when the result is too thin.
 */
export function liveBudgetPlan(c: { budgetInr: number; days: number; endsAt: Date }, ds: LiveDelivery[], addInr: number, addDays: number, now = Date.now()) {
  const endsAt = new Date(c.endsAt.getTime() + addDays * DAY);
  if (endsAt.getTime() <= now) throw new Error("This campaign's dates are over. Add days to keep it running.");
  const daysLeft = Math.max(Math.ceil((endsAt.getTime() - now) / DAY), 1);
  const total = ds.reduce((a, d) => a + d.budgetInr, 0);
  const plan = ds.map((d) => {
    const budgetInr = Math.round(d.budgetInr + (total ? addInr * (d.budgetInr / total) : addInr / ds.length));
    const leftPaise = Math.max(budgetInr * 100 - d.spendPaise, 0);
    return { id: d.id, platform: d.platform, budgetInr, leftPaise, dailyPaise: Math.round(leftPaise / daysLeft) };
  });
  const perDay = plan.reduce((a, p) => a + p.dailyPaise, 0);
  if (perDay < 30000) throw new Error(`That leaves ${rupees(perDay)} a day for ${daysLeft} days, under the ₹300 a day the ads need. Add money too, or fewer days.`);
  return { endsAt, daysLeft, days: c.days + addDays, budgetInr: c.budgetInr + addInr, deliveries: plan };
}

/** Puts a live-budget plan onto the platforms. One platform failing never stops the other. */
export async function applyLiveBudget(pool: Pool, campaignId: string, plan: ReturnType<typeof liveBudgetPlan>, lifetime: boolean, extended: boolean) {
  const q = queryOn(pool);
  const s = await loadAds(q);
  const errors: string[] = [];
  for (const p of plan.deliveries) {
    const [d] = await q<CampaignRow>("select * from campaign_deliveries where id = $1", [p.id]);
    try {
      if (p.platform === "meta") {
        const ctx = await deliveryCtx(s, d);
        if (!ctx) throw new Error("Meta isn't set up.");
        await metaUpdateAdset(ctx, d.external?.adsetId, lifetime
          ? { lifetimeBudgetPaise: p.budgetInr * 100, endsAt: extended ? plan.endsAt : undefined }
          : { dailyBudgetPaise: p.dailyPaise, endsAt: extended ? plan.endsAt : undefined });
      } else if (p.platform === "linkedin") {
        const ctx = await linkedinCtx(s);
        if (!ctx) throw new Error("LinkedIn ads aren't set up.");
        await linkedinSetBudget(ctx, d.external_campaign_id, p.dailyPaise);   // like Google: the sync ends it on the day
      } else {
        const ctx = await googleCtx(s);
        if (!ctx) throw new Error("Google Ads isn't set up.");
        await googleSetBudget(ctx, d.external?.budgetId, p.dailyPaise);   // Google has no end date here: the sync ends it on the day
      }
      await q("update campaign_deliveries set budget_inr = $2, daily_budget_paise = $3 where id = $1", [p.id, p.budgetInr, lifetime && p.platform === "meta" ? d.daily_budget_paise : p.dailyPaise]);
    } catch (e) { errors.push(`${p.platform === "meta" ? "Facebook/Instagram" : p.platform === "youtube" ? "YouTube" : p.platform === "linkedin" ? "LinkedIn" : "Google"}: ${(e as Error).message}`); }
  }
  return { errors };
}

/** The ads made for a Meta delivery, one per text version: version 1 is `adId`, the rest `adId_2`… */
export function adVersions(external: Record<string, any> | null | undefined) {
  const out: { n: number; adId: string }[] = [];
  for (const [k, v] of Object.entries(external ?? {})) {
    const m = /^adId(?:_(\d))?$/.exec(k);
    if (m && typeof v === "string") out.push({ n: m[1] ? Number(m[1]) : 1, adId: v });
  }
  return out.sort((a, b) => a.n - b.n);
}

/** Switches one text version's ad on or off on Meta; at least one version always keeps running. */
export async function setVersionLive(pool: Pool, campaignId: string, n: number, on: boolean) {
  const q = queryOn(pool);
  const [d] = await q<CampaignRow>("select * from campaign_deliveries where campaign_id = $1 and platform = 'meta' and status in ('live','paused') limit 1", [campaignId]);
  if (!d) throw new Error("This campaign has no Facebook/Instagram ads running.");
  const versions = adVersions(d.external);
  const v = versions.find((x) => x.n === n);
  if (!v) throw new Error("That version doesn't exist.");
  const paused = new Set<number>((d.external?.pausedVersions ?? []) as number[]);
  if (!on && versions.filter((x) => x.n !== n && !paused.has(x.n)).length === 0) throw new Error("Keep at least one version running, or pause the whole campaign instead.");
  const ctx = await deliveryCtx(await loadAds(q), d);
  if (!ctx) throw new Error("Meta isn't set up.");
  await metaSetStatus(ctx, v.adId, on);
  if (on) paused.delete(n); else paused.add(n);
  await q("update campaign_deliveries set external = $2 where id = $1", [d.id, JSON.stringify({ ...d.external, pausedVersions: [...paused].sort() })]);
}

/** The text each running ad should show now: the first version as at launch, then the other versions. */
export function liveTexts(campaignName: string, cr: Record<string, any>) {
  const first = (xs?: string[]) => (xs ?? []).find((x) => x?.trim());
  const headline = (first(cr.headlines) ?? adName(campaignName)).slice(0, 60);
  const one = { headline, primaryText: (first(cr.primaryTexts) ?? headline).slice(0, 500) };
  return [one, ...textVersions(cr).slice(1)];
}

/** Puts the campaign's saved text on its running Facebook/Instagram ads (Meta reviews them again). */
export async function pushLiveText(pool: Pool, campaignId: string) {
  const q = queryOn(pool);
  const [c] = await q<Record<string, any>>("select name, creatives from campaigns where id = $1", [campaignId]);
  if (!c) throw new Error("Campaign not found.");
  const [d] = await q<CampaignRow>("select * from campaign_deliveries where campaign_id = $1 and platform = 'meta' and status in ('live','paused') limit 1", [campaignId]);
  if (!d) throw new Error("This campaign has no Facebook/Instagram ads running.");
  const ctx = await deliveryCtx(await loadAds(q), d);
  if (!ctx) throw new Error("Meta isn't set up.");
  const texts = liveTexts(c.name, (c.creatives ?? {}) as Record<string, any>);
  const external = { ...(d.external ?? {}) } as Record<string, any>;
  const updated: { n: number; headline: string; primaryText: string }[] = [];
  for (const v of adVersions(d.external)) {
    const t = texts[v.n - 1];
    if (!t) continue;
    external[`creativeId${v.n === 1 ? "" : `_${v.n}`}`] = await metaUpdateAdText(ctx, v.adId, t);
    updated.push({ n: v.n, ...t });
  }
  await q("update campaign_deliveries set external = $2 where id = $1", [d.id, JSON.stringify(external)]);
  return updated;
}

/**
 * Reads the campaign back from Meta and sets each setting beside what was chosen. The expected side is
 * built exactly as the launch builds it (same goal fallback, button, radius and text rules).
 */
/** Puts the approved budget and end date back on Meta right away (the "Put back" button). */
export async function restoreCampaignOnMeta(pool: Pool, campaignId: string) {
  const q = queryOn(pool);
  const [c] = await q<CampaignRow>("select * from campaigns where id = $1", [campaignId]);
  if (!c) throw new Error("Campaign not found.");
  const [d] = await q<CampaignRow>("select * from campaign_deliveries where campaign_id = $1 and platform = 'meta' and status in ('live','paused') order by created_at desc limit 1", [campaignId]);
  if (!d) throw new Error("This campaign isn't running on Facebook or Instagram.");
  const ctx = await deliveryCtx(await loadAds(q), d);
  if (!ctx) throw new Error("Topsqill's Facebook ads connection isn't set up.");
  return restoreOnMeta(q, ctx, c, d);
}

export async function checkOnMeta(pool: Pool, campaignId: string): Promise<{ rows: CheckRow[]; checkedAt: string }> {
  const q = queryOn(pool);
  const s = await loadAds(q);
  const [c] = await q<CampaignRow>("select * from campaigns where id = $1", [campaignId]);
  if (!c) throw new Error("Campaign not found.");
  const [d] = await q<CampaignRow>("select * from campaign_deliveries where campaign_id = $1 and platform = 'meta' and external_campaign_id is not null order by created_at desc limit 1", [campaignId]);
  if (!d) throw new Error("This campaign hasn't been created on Facebook/Instagram yet.");
  const ctx = await deliveryCtx(s, d);
  if (!ctx) throw new Error("Meta isn't set up.");
  const [l] = c.listing_id ? await q<CampaignRow>("select lat, lng from listings where id = $1", [c.listing_id]) : [null];
  const [biz] = c.business_id ? await q<CampaignRow>("select industry_id from businesses where id = $1", [c.business_id]) : [null];
  const property = !!c.listing_id || !biz || String(biz.industry_id ?? "").startsWith("real_estate_");
  const housing = !!s.meta.housingCategory && property;
  const adv = effectiveAdvanced(c.advanced, c.goal);
  const f = metaFields(adv, housing);
  let goal = String(f.adset.optimization_goal);
  if (goal === "QUALITY_LEAD" && !ctx.crmDatasetId) goal = "LEAD_GENERATION";
  const r = housing ? Math.max(s.meta.radiusKm, 25) : s.meta.radiusKm;
  const radiusKm = Number(d.external?.radiusKm) || (l?.lat != null && l?.lng != null ? Math.min(Math.max(r, 1), 80) : Math.min(Math.max(r, 17), 80));
  const cr = (c.creatives ?? {}) as Record<string, any>;
  const first = (xs?: string[]) => (xs ?? []).find((x) => x?.trim()) ?? null;
  const audiences = await AudiencesService.forCampaign(q, c.owner_id, adv.audiences, housing);
  const leadForm = f.objective === "leads";
  const got = await metaReadBack(ctx, d.external_campaign_id);
  const rows = compareMeta({
    campaignObjective: f.campaignObjective, optimizationGoal: goal, housing, targeting: f.targeting, adset: f.adset, lifetime: f.lifetime,
    budgetPaise: f.lifetime ? Number(d.budget_inr) * 100 : Number(d.daily_budget_paise) || 0,
    endsAt: c.ends_at ? new Date(c.ends_at) : null, radiusKm, cta: ctaType(cr.cta, leadForm), leadForm,
    headline: first(cr.headlines)?.slice(0, 60) ?? null,
    primaryText: (first(cr.primaryTexts) ?? (c.listing_id ? null : first(cr.headlines)))?.slice(0, 500) ?? null,
    features: (creativeFeatures(adv)?.creative_features_spec as Record<string, { enroll_status: string }>) ?? null,
    ownAudiences: audiences.include.length,
  }, got);
  return { rows, checkedAt: new Date().toISOString() };
}

/**
 * Brings the latest spend and results back, charges the wallet for new spend
 * (plus Topsqill's fee), and ends the campaign when its time or money is up.
 */
/** A campaign name with Topsqill's own suffixes taken off, for the rare ad that has no text of its own. */
export const adName = (name: string) => String(name ?? "").replace(/\s*\(copy\)\s*$/i, "").replace(/\s*\|\s*[^|]*$/, "").trim() || String(name ?? "");

export async function syncCampaign(pool: Pool, campaignId: string, notify?: Notify) {
  const q = queryOn(pool);
  const s = await loadAds(q);
  const [c] = await q<CampaignRow>("select * from campaigns where id = $1", [campaignId]);
  if (!c) return null;
  const ds = await q<CampaignRow>("select * from campaign_deliveries where campaign_id = $1 and external_campaign_id is not null and status in ('live','paused')", [campaignId]);
  let spend = 0, clicks = 0, impressions = 0;
  for (const d of ds) {
    try {
      const st = d.platform === "meta"
        ? await (async () => {
            const ctx = await deliveryCtx(s, d);
            if (!ctx) return null;
            const [numbers, states] = await Promise.all([metaStats(ctx, d.external_campaign_id), metaAdStates(ctx, d.external_campaign_id).catch(() => null)]);
            return { ...numbers, ...(states ? { meta: states } : {}) };
          })()
        : d.platform === "linkedin"
          ? await (async () => {
              const ctx = await linkedinCtx(s);
              if (!ctx) return null;
              const [numbers, states] = await Promise.all([linkedinStats(ctx, d.external_campaign_id), linkedinCreatives(ctx, d.external_campaign_id).catch(() => null)]);
              const known = (d.external?.creatives ?? []) as { n: number; id: string }[];
              const nOf = (id: string) => known.find((k) => idOfUrn(k.id) === idOfUrn(id))?.n ?? null;
              return { ...numbers, ...(states ? { linkedin: states.map((x) => ({ ...x, n: nOf(x.id) })) } : {}) };
            })()
          : await (async () => { const ctx = await googleCtx(s); return ctx ? googleStats(ctx, d.external_campaign_id) : null; })();
      if (st) {
        await q("update campaign_deliveries set stats = $2, spend_paise = $3, synced_at = now() where id = $1", [d.id, JSON.stringify(st), st.spendPaise]);
        d.spend_paise = st.spendPaise; d.stats = st;
        await recordHealth(q, d.platform, null).catch(() => null);
      }
    } catch (e) {
      // Keep the last numbers and try again next time; a connection that stays broken is flagged to admins.
      await recordHealth(q, d.platform, (e as Error).message, notify).catch(() => null);
    }
    // Day-by-day and audience numbers are extra: their failure never holds up charging or ending.
    await syncInsights(q, s, campaignId, d).catch(() => null);
    // Autopilot: puts back a budget or end date changed on Meta and, when the member allows it, helps an
    // under-spending campaign reach more people. Never holds up charging or ending.
    if (d.platform === "linkedin" && d.status === "live" && c.status === "active" && c.auto_optimize) {
      await linkedinAutopilot(q, s, c, d).catch(async (e) => {
        const msg = (e as Error)?.message ?? String(e);
        const [prev] = await q("select 1 from campaign_optimizations where campaign_id = $1 and kind = 'autopilot_error' and created_at > now() - interval '1 day' limit 1", [campaignId]).catch(() => [1]);
        if (!prev) await logChange(q, campaignId, "autopilot_error", `Topsqill couldn't optimise this campaign on LinkedIn: ${msg}`, null, false).catch(() => null);
      });
    }
    if (d.platform === "meta" && d.status === "live" && c.status === "active") {
      await (async () => {
        const ctx = await deliveryCtx(s, d);
        if (!ctx) return;
        const [biz] = c.business_id ? await q<CampaignRow>("select industry_id from businesses where id = $1", [c.business_id]) : [null];
        const property = !!c.listing_id || !biz || String(biz.industry_id ?? "").startsWith("real_estate_");
        const days = await q<{ spend_paise: number; leads: number }>("select spend_paise, leads from campaign_insights_daily where delivery_id = $1 and day < $2 order by day desc limit 3", [d.id, istDay()]);
        const vs = await q<{ value: string; impressions: number; clicks: number; leads: number; spend_paise: number }>(
          "select value, impressions, clicks, leads, spend_paise from campaign_insight_breakdowns where delivery_id = $1 and dimension = 'ad'", [d.id]);
        const versionStats = vs.map((v) => ({ n: Number(/^Version (\d)$/.exec(v.value)?.[1] ?? 0), impressions: Number(v.impressions), clicks: Number(v.clicks), leads: Number(v.leads), spendPaise: Number(v.spend_paise) }))
          .map((v) => (v.n === 0 && vs.length === 1 ? { ...v, n: 1 } : v)).filter((v) => v.n > 0);
        const fee = Number(c.fee_pct ?? 0);
        const remainingPaise = Math.max(0, Math.floor((Number(c.hold_paise) - Number(c.charged_paise)) / (1 + fee / 100)));
        const remainingDays = c.ends_at ? Math.max(0, Math.ceil((new Date(c.ends_at).getTime() - Date.now()) / DAY_MS)) : 0;
        const targetCplPaise = Math.round(Number(c.forecast?.costPerLead ?? 0) * 100);
        const history = await q<{ day: string; impressions: number; clicks: number; leads: number }>(
          "select to_char(day, 'YYYY-MM-DD') as day, impressions, clicks, leads from campaign_insights_daily where delivery_id = $1 and day < $2 order by day", [d.id, istDay()]);
        const parts = await q<{ dimension: string; value: string; spend_paise: number; leads: number }>(
          "select dimension, value, spend_paise, leads from campaign_insight_breakdowns where delivery_id = $1 and dimension in ('age','hour')", [d.id]);
        const objective = effectiveAdvanced(c.advanced, c.goal).objective ?? "leads";
        await runAutopilot(q, ctx, c, d, {
          housing: !!s.meta.housingCategory && property, lastDaysSpendPaise: days.map((x) => Number(x.spend_paise)), notify, versionStats,
          budget: { targetCplPaise, lastDays: days.map((x) => ({ spendPaise: Number(x.spend_paise), leads: Number(x.leads) })), remainingPaise, remainingDays },
          totals: { impressions: Number(d.stats?.impressions ?? 0), reach: Number(d.stats?.reach ?? 0), leads: Number(d.stats?.leads ?? 0), spendPaise: Number(d.spend_paise ?? 0) },
          days: history.map((x) => ({ impressions: Number(x.impressions), clicks: Number(x.clicks) })),
          ages: parts.filter((x) => x.dimension === "age").map((x) => ({ value: x.value, spendPaise: Number(x.spend_paise), leads: Number(x.leads) })),
          objective,
        });
        // Advice, worked out once a day and shown once per campaign.
        const [fresh] = await q<CampaignRow>("select external from campaign_deliveries where id = $1", [d.id]);
        const adviceAt = fresh?.external?.adviceAt ? new Date(fresh.external.adviceAt).getTime() : 0;
        if (Date.now() - adviceAt > DAY_MS) {
          await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ adviceAt: new Date().toISOString() })]);
          const [{ n: leadsN, qualified }] = await q<{ n: number; qualified: number }>("select count(*)::int as n, count(*) filter (where qualified)::int as qualified from leads where campaign_id = $1", [campaignId]);
          const [drop] = await q("select 1 from ad_audiences where owner_id = $1 and kind = 'form_dropoff' and source->>'campaignId' = $2 limit 1", [c.owner_id, campaignId]);
          const [comp] = await q<{ new7: number; prev7: number }>(`select count(*) filter (where a.first_seen_at > now() - interval '7 days')::int as new7,
              count(*) filter (where a.first_seen_at <= now() - interval '7 days' and a.first_seen_at > now() - interval '14 days')::int as prev7
              from competitor_watch_ads a join competitor_watches w on w.id = a.watch_id where w.owner_id = $1`, [c.owner_id]).catch(() => [{ new7: 0, prev7: 0 }]);
          const seen = new Set((await q<{ kind: string }>("select kind from campaign_optimizations where campaign_id = $1 and kind like 'advice_%'", [campaignId])).map((r) => r.kind));
          const advice = adviceFor({
            now: new Date(), leads: leadsN, qualified, formIntent: c.advanced?.leadForm === "intent",
            hours: parts.filter((x) => x.dimension === "hour").map((x) => ({ value: x.value, leads: Number(x.leads) })),
            days: history.map((x) => ({ day: x.day, leads: Number(x.leads) })), impressions: Number(d.stats?.impressions ?? 0),
            launchedAt: c.launched_at ? new Date(c.launched_at) : null, hasDropoffAudience: !!drop, hasLeadForm: !!d.external?.formId,
            competitorNew7: Number(comp?.new7 ?? 0), competitorPrev7: Number(comp?.prev7 ?? 0), property,
          });
          for (const a of advice) if (!seen.has(a.kind)) await logChange(q, campaignId, a.kind, a.note, null);
        }
      })().catch(async (e) => {
        // Never holds up the sync, but shows on the campaign page (once a day) so it can't fail unseen.
        const msg = (e as Error)?.message ?? String(e);
        console.error(`autopilot ${campaignId}: ${msg}`);
        const [prev] = await q("select 1 from campaign_optimizations where campaign_id = $1 and kind = 'autopilot_error' and created_at > now() - interval '1 day' limit 1", [campaignId]).catch(() => [1]);
        if (!prev) await logChange(q, campaignId, "autopilot_error", `Topsqill couldn't check this campaign on Meta: ${msg}`, null, false).catch(() => null);
      });
    }
    spend += Number(d.spend_paise ?? 0); clicks += Number(d.stats?.clicks ?? 0); impressions += Number(d.stats?.impressions ?? 0);
  }
  const fee = Number(c.fee_pct ?? 0);
  const target = Math.round(spend * (1 + fee / 100));
  const [{ n: leads, qualified }] = await q<{ n: number; qualified: number }>(
    "select count(*)::int as n, count(*) filter (where qualified)::int as qualified from leads where campaign_id = $1", [campaignId]);

  await inTx(pool, async (tq) => {
    const [cur] = await tq<CampaignRow>("select charged_paise, hold_paise, owner_id from campaigns where id = $1 for update", [campaignId]);
    const delta = target - Number(cur.charged_paise);
    let charged = 0;
    if (delta > 0) {
      const holdLeft = c.status === "active" || c.status === "paused" ? Number(cur.hold_paise) - Number(cur.charged_paise) : 0;
      charged = await ledger.spend(tq, cur.owner_id, campaignId, delta, holdLeft, `spend:${campaignId}:${target}`, `Ad spend${fee ? ` + ${fee}% fee` : ""}`);
    }
    await tq(`update campaigns set charged_paise = charged_paise + $2, spend_inr = $3, clicks_count = $4, impressions_count = $5, leads_count = $6, qualified_count = $7, updated_at = now() where id = $1`,
      [campaignId, charged, Math.round(spend / 100), clicks, impressions, leads, qualified]);
  });

  // Time or money up: stop it on the platforms and give back what's left.
  const [after] = await q<CampaignRow>("select * from campaigns where id = $1", [campaignId]);
  if (after.status === "active" || after.status === "paused") {
    const timeUp = after.ends_at && new Date(after.ends_at).getTime() <= Date.now();
    const moneyUp = Number(after.charged_paise) >= Number(after.hold_paise) * 0.98;
    if (timeUp || moneyUp) await endCampaign(pool, campaignId, timeUp ? "Ended on schedule" : "Budget used", notify);
    else if (after.status === "active" && after.auto_optimize) await maybeOptimizeBudget(pool, campaignId, s, notify);
  }
  return { spendPaise: spend, clicks, impressions, leads };
}

export type PlatformHealth = { okAt?: string | null; errorAt?: string | null; error?: string | null; alertedAt?: string | null };
const HOUR = 3_600_000;

/**
 * Remembers each platform's last good sync and last error (Admin → Ads shows them). When a platform
 * keeps failing for over an hour - or at once when Meta says the token is dead - admins get one
 * alert a day until it works again, instead of spend and leads silently stopping.
 */
export async function recordHealth(q: Q, platform: string, error: string | null, notify?: Notify, now = Date.now()) {
  const [row] = await q<{ value: Record<string, PlatformHealth> }>("select value from app_settings where key = 'ads_health'");
  const all = row?.value ?? {};
  const h: PlatformHealth = { ...(all[platform] ?? {}) };
  let alert = false;
  if (!error) {
    // Only write when something changes, or once an hour, so a healthy sync stays cheap.
    if (h.okAt && !h.error && now - new Date(h.okAt).getTime() < HOUR) return { alerted: false };
    h.okAt = new Date(now).toISOString(); h.error = null; h.alertedAt = null;
  } else {
    h.error = error.slice(0, 300); h.errorAt = new Date(now).toISOString();
    const tokenDead = /token has expired or was revoked/.test(error);
    const brokenLong = !h.okAt || now - new Date(h.okAt).getTime() > HOUR;
    const quiet = !h.alertedAt || now - new Date(h.alertedAt).getTime() > 24 * HOUR;
    if ((tokenDead || brokenLong) && quiet && notify) { alert = true; h.alertedAt = new Date(now).toISOString(); }
  }
  await q(`insert into app_settings (key, value, updated_at) values ('ads_health', $1, now())
           on conflict (key) do update set value = excluded.value, updated_at = now()`, [JSON.stringify({ ...all, [platform]: h })]);
  if (alert && notify) {
    const admins = await q<{ id: string }>("select id from users where is_admin and status = 'active' limit 50");
    const name = platform === "meta" ? "Facebook/Instagram" : platform === "google" ? "Google Ads" : platform === "youtube" ? "YouTube (Google Ads)" : platform === "linkedin" ? "LinkedIn" : platform;
    for (const a of admins) {
      await notify({ userId: a.id, title: `Ads connection problem: ${name}`, body: `Results and charges for running campaigns aren't updating. ${h.error} · Admin → Ads → Check connections.`.slice(0, 500),
        targetType: "admin-ads", targetId: platform }).catch(() => null);
    }
  }
  return { alerted: alert };
}

const DAY_MS = 86_400_000;
/** Today's date in India (the ad accounts' timezone), as YYYY-MM-DD. */
const istDay = (t = Date.now()) => new Date(t + 5.5 * 3_600_000).toISOString().slice(0, 10);
const BREAKDOWN_EVERY_MS = 6 * 3_600_000;

/**
 * Stores a delivery's results per day (the last 7 days each sync, since launch the first time,
 * up to 90 days) and, every 6 hours, its all-time split by age, gender, placement, region or device.
 */
export async function syncInsights(q: Q, s: AdsSettings, campaignId: string, d: CampaignRow) {
  const platform = d.platform as Platform;
  const metaC = platform === "meta" ? await deliveryCtx(s, d) : null;
  const googleC = onGoogleAds(platform) ? await googleCtx(s) : null;
  const linkedinC = platform === "linkedin" ? await linkedinCtx(s) : null;
  if (!metaC && !googleC && !linkedinC) return;

  const [{ n }] = await q<{ n: number }>("select count(*)::int as n from campaign_insights_daily where delivery_id = $1", [d.id]);
  const launched = d.created_at ? new Date(d.created_at).getTime() : Date.now();
  const since = istDay(n ? Date.now() - 6 * DAY_MS : Math.max(launched, Date.now() - 89 * DAY_MS));
  const until = istDay();
  const days: DailyInsight[] = metaC ? await metaDaily(metaC, d.external_campaign_id, since, until)
    : linkedinC ? await linkedinDaily(linkedinC, d.external_campaign_id, since, until)
    : await googleDaily(googleC!, d.external_campaign_id, since, until);
  for (const r of days) {
    await q(`insert into campaign_insights_daily (id, campaign_id, delivery_id, platform, day, spend_paise, impressions, reach, clicks, leads, synced_at)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
             on conflict (delivery_id, day) do update set spend_paise = excluded.spend_paise, impressions = excluded.impressions,
               reach = excluded.reach, clicks = excluded.clicks, leads = excluded.leads, synced_at = now()`,
      [randomUUID(), campaignId, d.id, platform, r.day, r.spendPaise, r.impressions, r.reach, r.clicks, r.leads]);
  }

  const last = d.breakdowns_synced_at ? new Date(d.breakdowns_synced_at).getTime() : 0;
  if (Date.now() - last < BREAKDOWN_EVERY_MS) return;
  if (linkedinC) {
    // LinkedIn: no audience splits yet; results per ad (text version) when there's more than one.
    const known = (d.external?.creatives ?? []) as { n: number; id: string }[];
    if (known.length > 1) {
      const rows = await linkedinCreativeStats(linkedinC, d.external_campaign_id);
      await q("delete from campaign_insight_breakdowns where delivery_id = $1 and dimension = 'ad'", [d.id]);
      for (const r of rows) {
        const k = known.find((x) => idOfUrn(x.id) === idOfUrn(r.creative));
        if (!k) continue;
        await q(`insert into campaign_insight_breakdowns (id, campaign_id, delivery_id, platform, dimension, value, spend_paise, impressions, clicks, leads)
                 values ($1,$2,$3,'linkedin','ad',$4,$5,$6,$7,$8) on conflict (delivery_id, dimension, value) do nothing`,
          [randomUUID(), campaignId, d.id, `Version ${k.n}`, r.spendPaise, r.impressions, r.clicks, r.leads]);
      }
    }
    await q("update campaign_deliveries set breakdowns_synced_at = now() where id = $1", [d.id]);
    return;
  }
  const refused: Record<string, string> = {};
  const parts: BreakdownInsight[] = metaC ? await metaBreakdowns(metaC, d.external_campaign_id, (k, m) => { refused[k] = m.slice(0, 200); }) : await googleBreakdowns(googleC!, d.external_campaign_id);
  // Replace the whole set, so a slice that stops appearing doesn't linger.
  await q("delete from campaign_insight_breakdowns where delivery_id = $1", [d.id]);
  for (const b of parts) {
    await q(`insert into campaign_insight_breakdowns (id, campaign_id, delivery_id, platform, dimension, value, spend_paise, impressions, clicks, leads)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (delivery_id, dimension, value) do nothing`,
      [randomUUID(), campaignId, d.id, platform, b.dimension, b.value, b.spendPaise, b.impressions, b.clicks, b.leads]);
  }
  // Which splits the platform refused this time (shown on the campaign page instead of silently missing).
  await q("update campaign_deliveries set breakdowns_synced_at = now(), external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ breakdownRefused: refused })]);
}

const PLATFORM_NAME: Record<Platform, string> = { meta: "Facebook and Instagram", google: "Google Search", youtube: "YouTube", linkedin: "LinkedIn" };

/**
 * Phase 4, opt-in only: once a day at most, and only once both platforms have
 * enough qualified leads to compare, shifts a capped slice of tomorrow's
 * budget from the costlier platform to the cheaper one - never past the
 * campaign's own total, never below a sane daily floor, and always explained
 * back to the member. Silently gives up on any error; the budgets it last set
 * keep running untouched, and it tries again at the next sync.
 */
async function maybeOptimizeBudget(pool: Pool, campaignId: string, s: AdsSettings, notify?: Notify) {
  const q = queryOn(pool);
  const [c] = await q<CampaignRow>("select * from campaigns where id = $1", [campaignId]);
  if (!c?.auto_optimize || c.status !== "active") return;
  if (c.advanced?.budgetType === "lifetime") return;      // Meta paces a lifetime budget itself; daily shifts don't apply
  if (c.optimized_at && Date.now() - new Date(c.optimized_at).getTime() < 20 * 3600_000) return;

  const deliveries = (await q<CampaignRow>("select * from campaign_deliveries where campaign_id = $1 and status = 'live'", [campaignId]))
    .filter((d) => Number(d.daily_budget_paise) > 0);
  if (deliveries.length < 2) return;   // only meaningful running on two or more platforms

  // Qualified leads per platform: the platform the ad link said, else the lead's own source (lead forms).
  const leadRows = await q<{ p: string; qualified: number }>(
    "select coalesce(ad_platform, source::text) as p, count(*) filter (where qualified)::int as qualified from leads where campaign_id = $1 group by 1", [campaignId]);
  const pick = budgetShift(deliveries.map((d) => ({
    platform: d.platform, dailyPaise: Number(d.daily_budget_paise), spendPaise: Number(d.spend_paise ?? 0),
    qualified: leadRows.find((r) => r.p === d.platform)?.qualified ?? 0, floorPaise: PLATFORM_FLOOR[d.platform as Platform] ?? 30000,
  })));
  if (!pick) return;
  const fromD = deliveries.find((d) => d.platform === pick.from)!;
  const toD = deliveries.find((d) => d.platform === pick.to)!;
  try {
    await setDailyBudget(s, fromD, pick.fromDaily);
    await setDailyBudget(s, toD, pick.toDaily);
  } catch { return; }   // leave the budgets as they were; try again at the next sync

  await q("update campaign_deliveries set daily_budget_paise = $2 where id = $1", [fromD.id, pick.fromDaily]);
  await q("update campaign_deliveries set daily_budget_paise = $2 where id = $1", [toD.id, pick.toDaily]);
  const from = PLATFORM_NAME[pick.from as Platform], to = PLATFORM_NAME[pick.to as Platform];
  const fromCpl = Number.isFinite(pick.fromCpl) ? rupees(Math.round(pick.fromCpl)) : "none yet";
  const note = `Shifted ${rupees(pick.shiftPaise)}/day from ${from} to ${to}: ${to}'s cost per qualified lead (${rupees(Math.round(pick.toCpl))}) is lower than ${from}'s (${fromCpl}).`;
  await q("update campaigns set optimized_at = now(), optimize_note = $2, updated_at = now() where id = $1", [campaignId, note]);
  await logChange(q, campaignId, "budget_shift", note, { from: pick.from, to: pick.to, shiftPaise: pick.shiftPaise }).catch(() => null);
  if (notify) await notify({ userId: c.owner_id, title: "AI shifted your ad budget", body: note, targetType: "campaign", targetId: campaignId }).catch(() => null);
}

/** Each platform's lowest daily budget (Meta and Google ₹300; YouTube ₹500; LinkedIn ₹1,000). */
const PLATFORM_FLOOR: Record<Platform, number> = { meta: 30000, google: 30000, youtube: YT_MIN_DAILY_PAISE, linkedin: LI_MIN_DAILY_PAISE };

async function setDailyBudget(s: AdsSettings, d: CampaignRow, dailyPaise: number) {
  if (d.platform === "meta") { const ctx = await deliveryCtx(s, d); if (!ctx) throw new Error("Meta isn't set up."); await metaSetBudget(ctx, d.external?.adsetId, dailyPaise); }
  else if (d.platform === "linkedin") { const ctx = await linkedinCtx(s); if (!ctx) throw new Error("LinkedIn isn't set up."); await linkedinSetBudget(ctx, d.external_campaign_id, dailyPaise); }
  else { const ctx = await googleCtx(s); if (!ctx) throw new Error("Google Ads isn't set up."); await googleSetBudget(ctx, d.external?.budgetId, dailyPaise); }
}

const idOfUrn = (u: string | null | undefined) => String(u ?? "").split(":").pop() ?? "";

type LinkedInCreative = { id: string; n: number | null; intended: string; review: string; reasons: string[] };

/**
 * AI optimisation on LinkedIn, on each sync when the member allows it:
 * - pauses a text version that does clearly worse than another (once all have had 1,000+ views);
 * - raises the most paid per click ~20% when LinkedIn spends under half the daily budget two days
 *   running, never above Admin's ceiling, with two days between changes.
 * Rejected ads are rewritten by the growth autopilot (it has the AI writer). Every change is logged.
 */
async function linkedinAutopilot(q: Q, s: AdsSettings, c: CampaignRow, d: CampaignRow) {
  const ctx = await linkedinCtx(s);
  if (!ctx) return;
  const ext = (d.external ?? {}) as Record<string, any>;
  const states = (d.stats?.linkedin ?? null) as LinkedInCreative[] | null;
  if (!states) return;   // couldn't read the ads this time

  // 1. Text versions.
  const known = (ext.creatives ?? []) as { n: number; id: string }[];
  const paused = new Set<number>((ext.pausedVersions ?? []) as number[]);
  if (known.length > 1) {
    const vs = await q<{ value: string; impressions: number; clicks: number; leads: number; spend_paise: number }>(
      "select value, impressions, clicks, leads, spend_paise from campaign_insight_breakdowns where delivery_id = $1 and dimension = 'ad'", [d.id]);
    const live = new Set(states.filter((x) => x.intended === "ACTIVE" && x.n).map((x) => x.n as number));
    const stats = vs.map((v) => ({ n: Number(/^Version (\d)$/.exec(v.value)?.[1] ?? 0), impressions: Number(v.impressions), clicks: Number(v.clicks), leads: Number(v.leads), spendPaise: Number(v.spend_paise) }))
      .filter((v) => v.n > 0).map((v) => ({ ...v, paused: paused.has(v.n) || !live.has(v.n) }));
    const pick = versionToPause(stats);
    const cr = pick && known.find((k) => k.n === pick.n);
    if (pick && cr) {
      await linkedinSetCreative(ctx, cr.id, "PAUSED");
      paused.add(pick.n);
      await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1", [d.id, JSON.stringify({ pausedVersions: [...paused].sort() })]);
      await logChange(q, c.id, "pause_version", `LinkedIn: ${pick.note}`, { platform: "linkedin", n: pick.n });
    }
  }

  // 2. Bid: help an under-spending campaign win more auctions.
  const days = await q<{ spend_paise: number }>("select spend_paise from campaign_insights_daily where delivery_id = $1 and day < $2 order by day desc limit 2", [d.id, istDay()]);
  const cpcPaise = Number(ext.cpcPaise ?? ctx.maxCpcInr * 100);
  const step = linkedinBidStep({
    now: Date.now(), lastChangeAt: new Date(ext.bidChangedAt ?? d.created_at ?? c.launched_at ?? Date.now()).getTime(),
    adsActive: states.some((x) => x.review === "APPROVED" && x.intended === "ACTIVE"),
    dailyTargetPaise: Number(d.daily_budget_paise ?? 0), lastDaysSpendPaise: days.map((x) => Number(x.spend_paise)),
    cpcPaise, ceilingPaise: s.linkedin.maxCpcCeilingInr * 100,
  });
  if (!step) return;
  // Narrow audience and under-spending: reach more of the right people before paying more per click.
  const audience = ext.audience ? cleanAudience(ext.audience) : null;
  const wider = isNarrowed(audience) && Array.isArray(ext.locations) && ext.locations.length ? widerAudience(audience!) : null;
  if (wider) {
    const ok = await linkedinSetTargeting(ctx, d.external_campaign_id, ext.locations, isNarrowed(wider.audience) ? wider.audience : null).then(() => true, () => false);
    if (ok) {
      await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1",
        [d.id, JSON.stringify({ audience: wider.audience, bidChangedAt: new Date().toISOString() })]);
      await logChange(q, c.id, "audience_widened", `LinkedIn spent under half the daily budget two days running, so before paying more per click the audience was widened (${wider.dropped} dropped). Now: ${describeAudience(wider.audience)}.`, { platform: "linkedin", dropped: wider.dropped });
      return;
    }
  }
  if (step.kind === "bid_ceiling") {
    const [told] = await q("select 1 from campaign_optimizations where campaign_id = $1 and kind = 'bid_ceiling' limit 1", [c.id]);
    if (told) return;   // said once; the member or an admin decides
  }
  if (step.kind === "raise_cpc") await linkedinSetBid(ctx, d.external_campaign_id, step.cpcPaise);
  await q("update campaign_deliveries set external = coalesce(external, '{}'::jsonb) || $2::jsonb where id = $1",
    [d.id, JSON.stringify({ bidChangedAt: new Date().toISOString(), ...(step.kind === "raise_cpc" ? { cpcPaise: step.cpcPaise } : {}) })]);
  await logChange(q, c.id, step.kind, step.note, step.kind === "raise_cpc" ? { platform: "linkedin", fromPaise: cpcPaise, toPaise: step.cpcPaise } : { platform: "linkedin" });
}

/** Stops the campaign everywhere, marks it finished, and returns unspent money to the wallet. */
export async function endCampaign(pool: Pool, campaignId: string, reason: string, notify?: Notify) {
  const q = queryOn(pool);
  await setLive(pool, campaignId, false);
  const result = await inTx(pool, async (tq) => {
    const [c] = await tq<CampaignRow>("select * from campaigns where id = $1 for update", [campaignId]);
    if (!c || c.status === "completed") return null;
    const left = Math.max(Number(c.hold_paise) - Number(c.charged_paise), 0);
    await ledger.release(tq, c.owner_id, campaignId, left, `release:${campaignId}:end`, "Unspent budget returned");
    await tq("update campaigns set status = 'completed', end_reason = $2, ends_at = least(coalesce(ends_at, now()), now()), updated_at = now() where id = $1", [campaignId, reason]);
    return { ownerId: c.owner_id as string, left, charged: Number(c.charged_paise), name: c.name as string, leads: Number(c.leads_count) };
  });
  if (result && notify) {
    await notify({ userId: result.ownerId, title: `Campaign finished: ${reason.toLowerCase()}`,
      body: `${result.name.slice(0, 80)} · ${result.leads} lead${result.leads === 1 ? "" : "s"} · ${rupees(result.charged)} spent${result.left ? ` · ${rupees(result.left)} back in your wallet` : ""}`,
      targetType: "campaign", targetId: campaignId }).catch(() => null);
  }
  return result;
}

/** Today's date in India as YYYY-MM-DD. */
export const indiaToday = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * Approved campaigns with a start date wait as "scheduled"; on that day (India time) the worker
 * creates the ads. If no platform takes it, it goes back to review so an admin can look again.
 */
export async function launchDue(pool: Pool, notify?: Notify) {
  const q = queryOn(pool);
  const due = await q<{ id: string; owner_id: string; name: string }>(
    `select id, owner_id, name from campaigns where status = 'scheduled' and coalesce(advanced->>'startDate', '') <= $1`, [indiaToday()]);
  for (const c of due) {
    const results = await launchCampaign(pool, c.id, notify).catch((e) => [{ platform: "meta" as Platform, status: "failed" as const, error: (e as Error).message }]);
    if (results.some((r) => r.status === "live")) {
      if (notify) await notify({ userId: c.owner_id, title: "Your ads are live", body: `${String(c.name).slice(0, 80)} started today, as scheduled.`, targetType: "campaign", targetId: c.id }).catch(() => null);
    } else {
      await q("update campaigns set status = 'review', review_note = $2, updated_at = now() where id = $1 and status = 'scheduled'",
        [c.id, `Couldn't start on the scheduled day: ${results.map((r) => r.error).filter(Boolean).join("; ").slice(0, 400) || "unknown error"}`]);
      if (notify) await notify({ userId: c.owner_id, title: "Your ads didn't start yet", body: "Something went wrong on the start day. Our team is checking it; your money is still set aside.", targetType: "campaign", targetId: c.id }).catch(() => null);
    }
  }
  return { launched: due.length };
}

/**
 * The worker's regular run: every live or paused campaign, plus ones that
 * ended in the last three days (platforms report the last spend late).
 */
export async function syncAll(pool: Pool, notify?: Notify) {
  const q = queryOn(pool);
  await launchDue(pool, notify).catch(() => null);
  await flushConversions(pool).catch(() => null);
  await refreshMetaAccounts(q, notify).catch(() => null);
  const rows = await q<{ id: string }>(`select id from campaigns
     where status in ('active','paused') or (status = 'completed' and launched_at is not null and ends_at > now() - interval '3 days')`);
  let done = 0;
  for (const r of rows) { await syncCampaign(pool, r.id, notify).catch(() => null); done++; }
  return { synced: done };
}
