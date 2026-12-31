import { createHash } from "node:crypto";
/**
 * Meta (Facebook and Instagram) ads on Topsqill's own ad account, through the
 * Marketing API with a system user token. A campaign becomes:
 *   lead form (on Topsqill's Page) → campaign → ad set (area, budget, dates)
 *   → creative (photos or video, our ad text) → ad.
 * Everything is created paused and switched on only once all of it exists, so
 * a half-made campaign never spends.
 */
import { metaFields, creativeFeatures, type Advanced } from "../campaigns/advanced";

/** testLaunch: build everything on Meta (so Meta checks it) but never switch anything on: no spend, no public ad. */
/** The "when" question. A property ad may be after buyers or owners selling, so its default covers both. Used by Meta's form and the ad page. */
export function timelineQuestion(ad: { property?: boolean; purpose?: string }) {
  const options = (now: string, soon: string) => [{ key: "now", value: now }, { key: "3m", value: soon }, { key: "later", value: "Later, just exploring" }];
  if (ad.property === false) return { label: "When do you need it?", options: options("This week", "This month") };
  return { label: ad.purpose === "rent" ? "When do you want to move in?" : "When are you planning to sell/buy?", options: options("Within a month", "In 1 to 3 months") };
}

export type MetaCtx = { token: string; version: string; adAccountId: string; pageId: string; instagramUserId?: string; housing: boolean; testLaunch?: boolean; crmDatasetId?: string };

export class MetaError extends Error {
  constructor(message: string, public code?: number, public subcode?: number) { super(message); }
}

type GraphError = { message?: string; error_user_msg?: string; error_user_title?: string; code?: number; error_subcode?: number; is_transient?: boolean };

// Meta's throttling codes (app, user, page, ad account and business use-case limits).
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);
// Short waits between attempts. A launch or sync that still fails is picked up again by the next
// 15-minute sync, so there is no point waiting minutes here.
let retryDelaysMs = [1000, 4000];
/** Test hook: shorten the waits between retries. */
export function setMetaRetryDelays(ms: number[]) { retryDelaysMs = ms; }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function graph<T = any>(ctx: Pick<MetaCtx, "token" | "version">, path: string, init: { method?: "GET" | "POST" | "DELETE"; body?: Record<string, unknown>; raw?: string; query?: Record<string, string> } = {}): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${ctx.version}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  const method = init.method ?? (init.body || init.raw ? "POST" : "GET");
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= retryDelaysMs.length;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: { authorization: `Bearer ${ctx.token}`, ...(init.body || init.raw ? { "content-type": "application/json" } : {}) },
        body: init.raw ?? (init.body ? JSON.stringify(init.body) : undefined),
      });
    } catch (err) {
      // A dropped connection on a create may still have created the object, so only reads are retried.
      if (method === "GET" && !last) { await sleep(retryDelaysMs[attempt]); continue; }
      throw new MetaError(`Meta: couldn't reach Facebook (${(err as Error).message ?? "network error"}).`.slice(0, 280));
    }
    const json = await res.json().catch(() => ({})) as { error?: GraphError } & T;
    if (res.ok && !json.error) return json;
    const e = json.error;
    const rateLimited = e?.code != null && RATE_LIMIT_CODES.has(e.code);
    // Meta says these weren't carried out, so trying again can't create anything twice.
    const transient = rateLimited || e?.is_transient === true || e?.code === 1 || e?.code === 2 || (!e && res.status >= 500);
    if (transient && !last) { await sleep(retryDelaysMs[attempt]); continue; }
    if (e?.code === 190) throw new MetaError("Meta: Topsqill's Meta token has expired or was revoked. An admin makes a new system user token (Business settings → System users) and saves it.", 190, e.error_subcode);
    if (e?.error_subcode === 1870090) throw new MetaError("Meta: Topsqill's ad account hasn't accepted Facebook's Custom Audience terms yet. An admin accepts them once in Meta Business settings.");
    if (rateLimited) throw new MetaError("Meta: Facebook is limiting how fast Topsqill's ad account can make changes. It will try again on the next sync.");
    throw new MetaError(`Meta: ${e?.error_user_msg || e?.error_user_title || e?.message || res.status}`.slice(0, 280), e?.code, e?.error_subcode);
  }
}

/** Who the token belongs to and whether it can see the ad account and Page. */
export async function metaCheck(ctx: MetaCtx) {
  const me = await graph<{ id: string; name?: string }>(ctx, "me", { query: { fields: "id,name" } });
  const acct = ctx.adAccountId ? await graph<{ name?: string; account_status?: number; currency?: string }>(ctx, `act_${ctx.adAccountId}`, { query: { fields: "name,account_status,currency" } }) : null;
  const page = ctx.pageId ? await graph<{ name?: string }>(ctx, ctx.pageId, { query: { fields: "name" } }) : null;
  // Re-confirms the Page keeps sending us leadgen webhooks - cheap, idempotent, and the one place this
  // runs for a Page whose lead form was created before the subscribe call existed.
  if (ctx.pageId) await pageToken(ctx).then((t) => graph({ token: t, version: ctx.version }, `${ctx.pageId}/subscribed_apps`, { body: { subscribed_fields: "leadgen" } })).catch(() => {});
  return { user: me.name ?? me.id, adAccount: acct?.name ?? null, currency: acct?.currency ?? null, active: acct?.account_status === 1, page: page?.name ?? null };
}

/** Reads some fields of any Graph object with Topsqill's token (for the admin's connection checks). */
export async function metaRead<T = Record<string, any>>(ctx: Pick<MetaCtx, "token" | "version">, path: string, fields: string) {
  return graph<T>(ctx, path, { query: { fields } });
}

/** Whether Topsqill's Page sends lead webhooks to our app, and the fix: subscribing it. */
export async function metaPageLeadsSubscribed(ctx: MetaCtx) {
  const t = await pageToken(ctx);
  const r = await graph<{ data?: { id?: string; name?: string; subscribed_fields?: string[] }[] }>({ token: t, version: ctx.version }, `${ctx.pageId}/subscribed_apps`, { query: { fields: "id,name,subscribed_fields" } });
  return (r.data ?? []).some((a) => (a.subscribed_fields ?? []).includes("leadgen"));
}
export async function metaSubscribePageLeads(ctx: MetaCtx) {
  const t = await pageToken(ctx);
  await graph({ token: t, version: ctx.version }, `${ctx.pageId}/subscribed_apps`, { body: { subscribed_fields: ["leadgen"] } });
}

export async function pageToken(ctx: MetaCtx) {
  const p = await graph<{ access_token?: string }>(ctx, ctx.pageId, { query: { fields: "access_token" } });
  if (!p.access_token) throw new MetaError("Meta: the token can't manage Topsqill's Page (needs pages_manage_ads).");
  return p.access_token;
}

/** Waits (up to ~40 s, a launch runs while the admin waits) for Meta to process a video, then returns its preferred frame. */
let videoWaitMs = 4000;
export function setMetaVideoWait(ms: number) { videoWaitMs = ms; }
async function metaVideoCover(ctx: MetaCtx, videoId: string) {
  for (let i = 0; i < 10; i++) {
    const v = await graph<{ status?: { video_status?: string } }>(ctx, videoId, { query: { fields: "status" } }).catch(() => null);
    if (v?.status?.video_status === "error") throw new MetaError("Meta couldn't process the video. Try another file (MP4 works best).");
    if (v?.status?.video_status === "ready") {
      const th = await graph<{ data?: { uri: string; is_preferred?: boolean }[] }>(ctx, `${videoId}/thumbnails`).catch(() => null);
      const pick = th?.data?.find((x) => x.is_preferred) ?? th?.data?.[0];
      if (pick?.uri) return pick.uri;
    }
    await sleep(videoWaitMs);
  }
  throw new MetaError("Meta is still processing the video. Approve again in a minute, or add a photo to use as the video's cover.");
}

/**
 * Stills from a video for checking it: the video is added to the ad account's library (nothing is
 * shown or spent) and Meta's own frames come back once it's processed. Null while still processing.
 */
export async function metaVideoFrames(ctx: MetaCtx, fileUrl: string, name: string, existingVideoId?: string | null): Promise<{ videoId: string; frames: string[] } | { videoId: string; frames: null }> {
  const videoId = existingVideoId || (await graph<{ id: string }>(ctx, `act_${ctx.adAccountId}/advideos`, { body: { file_url: fileUrl, name: name.slice(0, 80) } })).id;
  const v = await graph<{ status?: { video_status?: string } }>(ctx, videoId, { query: { fields: "status" } }).catch(() => null);
  if (v?.status?.video_status === "error") throw new MetaError("Meta couldn't process the video.");
  if (v?.status?.video_status !== "ready") return { videoId, frames: null };
  const th = await graph<{ data?: { uri: string; is_preferred?: boolean }[] }>(ctx, `${videoId}/thumbnails`).catch(() => null);
  const all = (th?.data ?? []).map((x) => x.uri).filter(Boolean);
  // Beginning, middle and end, so a video that only starts well still shows what it is.
  const frames = all.length <= 3 ? all : [all[0], all[Math.floor(all.length / 2)], all[all.length - 1]];
  return { videoId, frames };
}

/** Where Meta puts a city's centre, to tell which extra places already sit inside it. */
async function cityCentre(ctx: MetaCtx, key: string) {
  const r = await graph<{ data?: { cities?: Record<string, { latitude?: number; longitude?: number }> } }>(ctx, "search", {
    query: { type: "adgeolocationmeta", cities: JSON.stringify([key]) },
  });
  const c = r.data?.cities?.[key];
  return c?.latitude != null && c?.longitude != null ? { lat: c.latitude, lng: c.longitude } : null;
}
function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Meta's id for a city, when the listing has no map pin. */
async function cityKey(ctx: MetaCtx, city: string) {
  const r = await graph<{ data?: { key: string; name: string; country_code: string }[] }>(ctx, "search", {
    query: { type: "adgeolocation", location_types: JSON.stringify(["city"]), q: city, country_code: "IN", limit: "1" },
  });
  return r.data?.[0]?.key ?? null;
}

export type MetaAd = {
  name: string;
  link: string;                     // the listing page, with our tracking
  privacyUrl: string;
  headline: string; primaryText: string; description: string;
  pictures: string[];               // 1 = single image ad, 2+ = carousel
  video?: { url: string; thumbnail: string } | null;
  place: { lat: number | null; lng: number | null; city: string; radiusKm: number };
  extraPlaces?: { lat: number; lng: number; radiusKm: number }[];       // additional localities targeted alongside `place`
  excludePlaces?: { lat: number; lng: number; radiusKm: number }[];     // areas carved out of the targeted radius
  dailyBudgetPaise: number;
  endsAt: Date;
  purpose: "sale" | "rent";
  /** The member's Advanced settings (objective, audience, placements, bidding); none = the defaults. */
  advanced?: Advanced | null;
  /** The member's own audiences on Meta (already checked to be theirs): show only to / never to. */
  audienceIds?: { include: string[]; exclude: string[] };
  /** Other headline/text versions to run as their own ads (text versions on). */
  variants?: { headline: string; primaryText: string }[];
  /** This platform's share of the whole budget - used instead of the daily budget with a lifetime budget. */
  totalBudgetPaise?: number;

  /** False for any business other than real estate: no housing category, no buying-timeline question. */
  property?: boolean;
  businessName?: string;
  ctaLabel?: string;                // the button text chosen in Ad studio, e.g. "Call now"
};

export { ctaType } from "./buttons";
import { ctaType } from "./buttons";

/** The form's questions: name, phone and email always; then the member's choices. Question keys are what the lead webhook reads back. */
function leadQuestions(ad: MetaAd) {
  const f = ad.advanced?.form ?? {};
  const qs: Record<string, unknown>[] = [{ type: "FULL_NAME" }, { type: "PHONE" }, { type: "EMAIL" }];
  for (const t of f.extraFields ?? []) qs.push({ type: t });
  if (f.askTimeline !== false) qs.push({ type: "CUSTOM", key: "timeline", ...timelineQuestion(ad) });
  (f.questions ?? []).forEach((q, i) => {
    qs.push({ type: "CUSTOM", key: `q${i + 1}`, label: q.label,
      ...(q.options?.length ? { options: q.options.map((o, j) => ({ key: `q${i + 1}_${j + 1}`, value: o })) } : {}) });
  });
  // WhatsApp only messages people who agreed to it, so the form asks before the instant reply is sent.
  if (f.whatsappReply) {
    qs.push({ type: "CUSTOM", key: "whatsapp_ok", label: "Can we send you the details on WhatsApp?",
      options: [{ key: "yes", value: "Yes, on WhatsApp" }, { key: "no", value: "No, just call me" }] });
  }
  return qs;
}

function thankYouPage(ad: MetaAd) {
  const f = ad.advanced?.form ?? {};
  const base = ad.property === false
    ? { title: "Thanks! We'll be in touch shortly.", body: `${ad.businessName ?? "The business"} will contact you on the number you shared.`.slice(0, 160), button_text: "See the details" }
    : { title: "Thanks! We'll call you shortly.", body: "The property expert will contact you on the number you shared.", button_text: "See the property" };
  const title = f.thanksTitle ?? base.title, body = f.thanksBody ?? base.body;
  // Meta wants the full number with +91 and the ISO country "IN" (checked against the live API:
  // "9876543210"/"+91", "9876543210"/"IN" and "919876543210"/"91" are all refused).
  const digits = String(f.phone ?? "").replace(/\D/g, "");
  const local = digits.length >= 10 ? digits.slice(-10) : "";
  return f.thanksButton === "call" && local
    ? { title, body, button_type: "CALL_BUSINESS", button_text: "Call now", business_phone_number: `+91${local}`, country_code: "IN" }
    : { title, body, button_type: "VIEW_WEBSITE", button_text: base.button_text, website_url: ad.link };
}

/** Creates the whole campaign, switched on. Returns Meta's ids for everything made. */
export async function metaLaunch(ctx: MetaCtx, ad: MetaAd, onStep?: (ids: Record<string, string>) => Promise<void>) {
  const ids: Record<string, string> = {};
  const save = async () => { await onStep?.({ ...ids }); };
  const act = `act_${ctx.adAccountId}`;

  const housing = ctx.housing && ad.property !== false;
  const adv = metaFields(ad.advanced, housing);
  // Optimising for quality leads ("conversion leads") needs Topsqill's CRM dataset sending lead stages back
  // to Meta; without it Meta refuses the goal, so the ad set optimises for leads instead.
  if (adv.adset.optimization_goal === "QUALITY_LEAD" && !ctx.crmDatasetId) adv.adset.optimization_goal = "LEAD_GENERATION";
  const leadsObjective = adv.objective === "leads";

  // 1. Lead form on Topsqill's Page: name and phone are filled in from the person's profile.
  //    Only lead campaigns have one; visits and reach campaigns send people to the page itself.
  const form = ad.advanced?.form ?? {};
  if (leadsObjective) {
    const pToken = await pageToken(ctx);
    // Without this the Page never tells Meta to send us leadgen webhooks, so a filled-in form never reaches Topsqill.
    await graph({ token: pToken, version: ctx.version }, `${ctx.pageId}/subscribed_apps`, { body: { subscribed_fields: "leadgen" } }).catch(() => {});
    const made = await graph<{ id: string }>({ token: pToken, version: ctx.version }, `${ctx.pageId}/leadgen_forms`, { body: {
      // Meta needs a new name for every form (archived ones keep theirs), so a same-day retry gets its own: date and time.
      name: `${ad.name.slice(0, 75)} · ${new Date().toISOString().slice(0, 19).replace("T", " ")}`,
      locale: "EN_US",
      // "Higher intent": Meta adds a review-and-confirm step before the form is sent.
      ...(adv.leadFormIntent ? { is_optimized_for_quality: true } : {}),
      questions: leadQuestions(ad),
      ...(form.introTitle || form.introText ? { context_card: {
        title: (form.introTitle ?? ad.headline).slice(0, 60), style: "PARAGRAPH_STYLE",
        content: [form.introText ?? ad.description].filter(Boolean), button_text: "Continue",
      } } : {}),
      privacy_policy: { url: ad.privacyUrl, link_text: "Privacy policy" },
      follow_up_action_url: ad.link,
      thank_you_page: thankYouPage(ad),
    } });
    ids.formId = made.id; await save();
  }

  // 2. Campaign (lead generation). Property ads may need Meta's housing category; it's a setting.
  // Only property ads ever go under it - every other business is a normal ad.
  const campaign = await graph<{ id: string }>(ctx, `${act}/campaigns`, { body: {
    name: ad.name.slice(0, 100), objective: adv.campaignObjective, status: "PAUSED", buying_type: "AUCTION",
    special_ad_categories: housing ? ["HOUSING"] : [],
    ...(housing ? { special_ad_category_country: ["IN"] } : {}),
    is_adset_budget_sharing_enabled: false,
  } });
  ids.campaignId = campaign.id; await save();

  // 3. Ad set: where (around the property, or the city), how much a day, until when.
  const radius = housing ? Math.max(ad.place.radiusKm, 25) : ad.place.radiusKm;   // housing ads need a wider area
  let geo: Record<string, unknown>;
  let centre: { lat: number; lng: number; km: number } | null = null;
  if (ad.place.lat != null && ad.place.lng != null) {
    const km = Math.min(Math.max(radius, 1), 80);
    geo = { custom_locations: [{ latitude: ad.place.lat, longitude: ad.place.lng, radius: km, distance_unit: "kilometer" }] };
    centre = { lat: ad.place.lat, lng: ad.place.lng, km };
  } else {
    const key = await cityKey(ctx, ad.place.city);
    // Meta only takes 17-80 km (10-50 miles) around a city; a smaller setting is rounded up to its minimum.
    const km = Math.min(Math.max(radius, 17), 80);
    geo = key ? { cities: [{ key, radius: km, distance_unit: "kilometer" }] } : { countries: ["IN"] };
    const c = key ? await cityCentre(ctx, key).catch(() => null) : null;
    if (c) centre = { ...c, km };
  }
  // Extra localities targeted alongside the primary point/city (India has no postal-code
  // targeting on Meta, so each extra locality is its own point+radius, same as the primary one).
  // Meta refuses a place that overlaps another targeted one ("Remove a conflicting location"). A city
  // reaches its own edge plus the radius, so a place that touches the main circle is already covered.
  const extra = (ad.extraPlaces ?? [])
    .filter((p) => !centre || kmBetween(centre, p) > centre.km + p.radiusKm)
    .map((p) => ({ latitude: p.lat, longitude: p.lng, radius: Math.min(Math.max(p.radiusKm, 1), 50), distance_unit: "kilometer" }));
  const baseGeo = geo;
  if (extra.length) geo = { ...geo, custom_locations: [...((geo.custom_locations as unknown[]) ?? []), ...extra] };
  // Meta refuses location exclusions under the housing category (a hard error that would fail the
  // whole launch), so those areas are left out on Facebook/Instagram; Google still excludes them.
  const excludedGeo = !housing && ad.excludePlaces?.length
    ? { custom_locations: ad.excludePlaces.map((p) => ({ latitude: p.lat, longitude: p.lng, radius: Math.min(Math.max(p.radiusKm, 1), 50), distance_unit: "kilometer" })) }
    : undefined;
  const adsetBody = (geoLocations: Record<string, unknown>, goal = adv.adset.optimization_goal) => ({
    name: metaName(ad.name, "audience"), campaign_id: campaign.id, status: "PAUSED",
    ...(adv.lifetime && ad.totalBudgetPaise
      ? { lifetime_budget: Math.max(ad.totalBudgetPaise, 10000) }
      : { daily_budget: Math.max(ad.dailyBudgetPaise, 10000) }),
    ...adv.adset, optimization_goal: goal,
    ...(leadsObjective ? { promoted_object: { page_id: ctx.pageId } } : {}),
    start_time: new Date().toISOString(), end_time: ad.endsAt.toISOString(),
    targeting: {
      geo_locations: geoLocations,
      ...(excludedGeo ? { excluded_geo_locations: excludedGeo } : {}),
      ...adv.targeting,
      ...(ad.audienceIds?.include.length ? { custom_audiences: ad.audienceIds.include.map((id) => ({ id })) } : {}),
      ...(ad.audienceIds?.exclude.length ? { excluded_custom_audiences: ad.audienceIds.exclude.map((id) => ({ id })) } : {}),
      // Showing only to the member's own audience is a firm limit, so Meta's audience expansion is off.
      ...(ad.audienceIds?.include.length ? { targeting_automation: { advantage_audience: 0 } } : {}),
    },
  });
  const adset = await graph<{ id: string }>(ctx, `${act}/adsets`, { body: adsetBody(geo) }).catch((err) => {
    const msg = String((err as Error)?.message);
    // When the main area's centre isn't known, an extra place inside it is only found out here.
    if (extra.length && /conflicting location/i.test(msg)) return graph<{ id: string }>(ctx, `${act}/adsets`, { body: adsetBody(baseGeo) });
    // The account isn't set up for quality-lead optimisation yet: optimise for leads rather than fail.
    if (adv.adset.optimization_goal === "QUALITY_LEAD" && /performance goal|optimization_goal/i.test(msg)) return graph<{ id: string }>(ctx, `${act}/adsets`, { body: adsetBody(geo, "LEAD_GENERATION") });
    throw err;
  });
  ids.adsetId = adset.id; await save();

  // 4. Creative: video, carousel, or one photo, with our text and the lead form. With text versions,
  //    each version is its own creative and ad in the same ad set, and Meta favours the best one.
  const cta = { type: ctaType(ad.ctaLabel, !!ids.formId), value: ids.formId ? { lead_gen_form_id: ids.formId } : { link: ad.link } };
  const ig = ctx.instagramUserId ? { instagram_user_id: ctx.instagramUserId } : {};
  let videoId: string | null = null;
  if (ad.video) {
    const v = await graph<{ id: string }>(ctx, `${act}/advideos`, { body: { file_url: ad.video.url, name: ad.name.slice(0, 80) } });
    ids.videoId = videoId = v.id;
  }
  // Meta needs a cover image for every video ad. Without a photo in the campaign, Meta's own frame
  // from the video is used, which exists once Meta has processed the video.
  let videoCover = ad.video?.thumbnail || "";
  if (ad.video && videoId && !videoCover) videoCover = await metaVideoCover(ctx, videoId);
  const specFor = (headline: string, text: string): Record<string, unknown> => {
    if (ad.video && videoId) {
      return { page_id: ctx.pageId, ...ig, video_data: { video_id: videoId, image_url: videoCover, message: text, title: headline, link_description: ad.description, call_to_action: cta } };
    }
    if (ad.pictures.length > 1) {
      return { page_id: ctx.pageId, ...ig, link_data: {
        message: text, link: ad.link, call_to_action: cta, multi_share_end_card: false,
        child_attachments: ad.pictures.slice(0, 10).map((p, i) => ({ link: ad.link, picture: p, name: i === 0 ? headline : headline.slice(0, 40), description: ad.description, call_to_action: cta })),
      } };
    }
    return { page_id: ctx.pageId, ...ig, link_data: { message: text, link: ad.link, picture: ad.pictures[0], name: headline, description: ad.description, call_to_action: cta } };
  };
  // Meta's AI touch-ups aren't offered with WhatsApp Status.
  const features = ad.advanced?.whatsappStatus ? null : creativeFeatures(ad.advanced);
  const versions = [{ headline: ad.headline, primaryText: ad.primaryText }, ...(ad.variants ?? [])].slice(0, 5);
  const adIds: string[] = [];
  for (const [i, v] of versions.entries()) {
    const n = i === 0 ? "" : `_${i + 1}`;
    const label = versions.length > 1 ? `version ${i + 1}` : "ad";
    const makeCreative = () => graph<{ id: string }>(ctx, `${act}/adcreatives`, { body: {
      name: metaName(ad.name, `creative${versions.length > 1 ? ` ${i + 1}` : ""}`), object_story_spec: specFor(v.headline, v.primaryText),
      ...(features ? { degrees_of_freedom_spec: features } : {}),
    } });
    const creative = await makeCreative().catch((err) => {
      // Meta still refused the button for this kind of ad: use "Learn more" rather than fail the launch.
      if (cta.type !== "LEARN_MORE" && /CTA type|call_to_action/i.test(String((err as Error)?.message))) { cta.type = "LEARN_MORE"; return makeCreative(); }
      throw err;
    });
    ids[`creativeId${n}`] = creative.id; await save();

    // 5. The ad (paused until everything exists).
    const created = await graph<{ id: string }>(ctx, `${act}/ads`, { body: { name: metaName(ad.name, label), adset_id: adset.id, creative: { creative_id: creative.id }, status: "PAUSED" } });
    ids[`adId${n}`] = created.id; adIds.push(created.id); await save();
  }
  // Video first, photos too: with a video and 2+ photos, the photos run as a carousel version beside
  // the video ads (first text), so Meta can show each person the format they respond to.
  if (ad.video && videoId && ad.pictures.length >= 2 && versions.length < 5) {
    const k = versions.length + 1;
    const v = versions[0];
    const carousel = { page_id: ctx.pageId, ...ig, link_data: {
      message: v.primaryText, link: ad.link, call_to_action: cta, multi_share_end_card: false,
      child_attachments: ad.pictures.slice(0, 10).map((p, i) => ({ link: ad.link, picture: p, name: i === 0 ? v.headline : v.headline.slice(0, 40), description: ad.description, call_to_action: cta })),
    } };
    const creative = await graph<{ id: string }>(ctx, `${act}/adcreatives`, { body: {
      name: metaName(ad.name, "photos"), object_story_spec: carousel, ...(features ? { degrees_of_freedom_spec: features } : {}),
    } }).catch(() => null);   // the video ads are what matter; photos are a bonus
    if (creative) {
      ids[`creativeId_${k}`] = creative.id; await save();
      const created = await graph<{ id: string }>(ctx, `${act}/ads`, { body: { name: metaName(ad.name, `photos, version ${k}`), adset_id: adset.id, creative: { creative_id: creative.id }, status: "PAUSED" } }).catch(() => null);
      if (created) { ids[`adId_${k}`] = created.id; adIds.push(created.id); await save(); }
    }
  }
  // Then switch everything on (a test launch leaves it all paused).
  if (!ctx.testLaunch) for (const id of [...adIds, adset.id, campaign.id]) await graph(ctx, id, { body: { status: "ACTIVE" } });
  return ids;
}

/**
 * Removes what a launch built before it failed: the campaign (Meta deletes its ad sets and ads with it)
 * and the lead form (forms can't be deleted, only archived). Best effort: a retry starts clean either way.
 */
export async function metaCleanupPartial(ctx: MetaCtx, partial: Record<string, string> | null | undefined) {
  if (!partial) return;
  if (partial.campaignId) await graph(ctx, partial.campaignId, { method: "DELETE" }).catch(() => null);
  if (partial.formId) {
    const pToken = await pageToken(ctx).catch(() => null);
    if (pToken) await graph({ token: pToken, version: ctx.version }, partial.formId, { body: { status: "ARCHIVED" } }).catch(() => null);
  }
}

/** A creative's story with new text: everything else (video, photos, button, lead form) stays as it was. */
export function withNewText(spec: Record<string, any>, headline: string, text: string) {
  const out = JSON.parse(JSON.stringify(spec ?? {}));
  // Meta reads back both a cover link and its hash, but takes only one of them when creating.
  if (out.video_data) { out.video_data.message = text; out.video_data.title = headline; if (out.video_data.image_url) delete out.video_data.image_hash; }
  if (out.link_data?.picture) delete out.link_data.image_hash;
  if (out.link_data) {
    out.link_data.message = text;
    if (Array.isArray(out.link_data.child_attachments)) {
      out.link_data.child_attachments = out.link_data.child_attachments.map((c: Record<string, unknown>, i: number) => ({ ...c, name: i === 0 ? headline : headline.slice(0, 40) }));
    } else out.link_data.name = headline;
  }
  return out;
}

/**
 * Meta doesn't let a running ad's text be edited, so this copies the ad's creative with new text and
 * points the ad at the copy. Meta reviews the ad again; its results and spend so far stay with it.
 */
export async function metaUpdateAdText(ctx: MetaCtx, adId: string, v: { headline: string; primaryText: string }) {
  const ad = await graph<{ name?: string; creative?: { id: string; name?: string; object_story_spec?: Record<string, any>; degrees_of_freedom_spec?: Record<string, unknown> } }>(
    ctx, adId, { query: { fields: "name,creative{id,name,object_story_spec,degrees_of_freedom_spec}" } });
  const cr = ad.creative;
  if (!cr?.object_story_spec) throw new MetaError("Meta: couldn't read this ad's current creative.");
  const spec = withNewText(cr.object_story_spec, v.headline, v.primaryText);
  const name = `${(cr.name ?? ad.name ?? "creative").replace(/ · text \d+$/, "")} · text ${Date.now() % 100000}`.slice(0, 100);
  const make = (withFeatures: boolean) => graph<{ id: string }>(ctx, `act_${ctx.adAccountId}/adcreatives`, { body: {
    name, object_story_spec: spec, ...(withFeatures && cr.degrees_of_freedom_spec ? { degrees_of_freedom_spec: cr.degrees_of_freedom_spec } : {}),
  } });
  // What Meta reads back for creative features isn't always accepted as-is when sent again.
  const created = await make(true).catch((err) => { if (cr.degrees_of_freedom_spec) return make(false); throw err; });
  await graph(ctx, adId, { body: { creative: { creative_id: created.id } } });
  return created.id;
}

/** The ad set as Meta has it now: budget, end, audience, bidding and whether Meta is still learning. */
export async function metaAdsetNow(ctx: Pick<MetaCtx, "token" | "version">, adsetId: string) {
  return graph<Record<string, any>>(ctx, adsetId, { query: { fields: "daily_budget,lifetime_budget,end_time,targeting,bid_strategy,bid_amount,learning_stage_info,effective_status" } });
}

/** Changes some of an ad set's fields (targeting, bid) as they are. */
export async function metaPatchAdset(ctx: Pick<MetaCtx, "token" | "version">, adsetId: string, body: Record<string, unknown>) {
  await graph(ctx, adsetId, { body });
}

/** Pause, resume or stop. A stopped campaign is paused (Meta keeps its results). */
export async function metaSetStatus(ctx: Pick<MetaCtx, "token" | "version" | "testLaunch">, campaignId: string, on: boolean) {
  await graph(ctx, campaignId, { body: { status: on && !ctx.testLaunch ? "ACTIVE" : "PAUSED" } });
}

/** Changes the ad set's daily budget - used by the opt-in budget reallocator, never below Meta's own floor. */
export async function metaSetBudget(ctx: Pick<MetaCtx, "token" | "version">, adsetId: string, dailyBudgetPaise: number) {
  await graph(ctx, adsetId, { body: { daily_budget: Math.max(Math.round(dailyBudgetPaise), 10000) } });
}

/**
 * Changes a running ad set: a new daily or lifetime budget (never below Meta's floor), and/or a later
 * end date. REQUIRES_META_API_VALIDATION: Meta refuses a lifetime budget below what's already spent.
 */
export async function metaUpdateAdset(ctx: Pick<MetaCtx, "token" | "version">, adsetId: string, u: { dailyBudgetPaise?: number; lifetimeBudgetPaise?: number; endsAt?: Date }) {
  const body: Record<string, unknown> = {};
  if (u.lifetimeBudgetPaise != null) body.lifetime_budget = Math.max(Math.round(u.lifetimeBudgetPaise), 10000);
  else if (u.dailyBudgetPaise != null) body.daily_budget = Math.max(Math.round(u.dailyBudgetPaise), 10000);
  if (u.endsAt) body.end_time = u.endsAt.toISOString();
  if (Object.keys(body).length) await graph(ctx, adsetId, { body });
}

/** Results so far, all time. Spend comes back in rupees as text. */
export async function metaStats(ctx: Pick<MetaCtx, "token" | "version">, campaignId: string) {
  const r = await graph<{ data?: InsightRow[] }>(ctx, `${campaignId}/insights`, {
    query: { fields: "spend,impressions,clicks,actions,reach", date_preset: "maximum" },
  });
  const { spendPaise, impressions, clicks, leads } = insightNumbers(r.data?.[0] ?? {});
  const reach = Number((r.data?.[0] as { reach?: string } | undefined)?.reach) || 0;
  return { spendPaise, impressions, clicks, leads, reach };
}

/**
 * What Meta is actually doing with the campaign's ads: in review, active, rejected, or stuck on an issue
 * (e.g. billing). A campaign can be "on" in Ads Manager while none of its ads deliver; this says why.
 */
export type MetaAdState = {
  name: string; status: string; issues: string[];
  /** Meta's delivery checks that are stopping the ad, e.g. the account's spending limit. */
  blocked?: { code: string; text: string }[];
  /** The ad account's limit and use, when that limit is what stops it. Shown to admins only. */
  account?: { limitPaise: number; usedPaise: number };
};
type DeliveryCheck = { check_name?: string; summary?: string; description?: string };

export async function metaAdStates(ctx: Pick<MetaCtx, "token" | "version" | "adAccountId">, campaignId: string): Promise<MetaAdState[]> {
  type Row = { name?: string; effective_status?: string; issues_info?: { error_summary?: string; error_message?: string }[]; ad_review_feedback?: { global?: Record<string, string> }; failed_delivery_checks?: DeliveryCheck[] };
  const [sets, ads] = await Promise.all([
    graph<{ data?: Row[] }>(ctx, `${campaignId}/adsets`, { query: { fields: "name,effective_status,issues_info", limit: "10" } }),
    graph<{ data?: Row[] }>(ctx, `${campaignId}/ads`, { query: { fields: "name,effective_status,issues_info,ad_review_feedback,failed_delivery_checks", limit: "25" } }),
  ]);
  // The limit's amounts make that message exact; without them it still says what happened.
  const limited = (ads.data ?? []).some((r) => r.failed_delivery_checks?.some((c) => c.check_name === "spending_limit_reached"));
  const acc = limited
    ? await graph<{ spend_cap?: string; amount_spent?: string }>(ctx, `act_${ctx.adAccountId}`, { query: { fields: "spend_cap,amount_spent" } }).catch(() => null)
    : null;
  const account = Number(acc?.spend_cap) ? { limitPaise: Number(acc!.spend_cap), usedPaise: Number(acc!.amount_spent) || 0 } : undefined;
  const one = (r: Row, kind: string): MetaAdState => ({
    ...(r.failed_delivery_checks?.length ? {
      blocked: r.failed_delivery_checks.map((c) => ({ code: c.check_name ?? "", text: (c.summary || c.description || "").slice(0, 300) })),
      ...(account && r.failed_delivery_checks.some((c) => c.check_name === "spending_limit_reached") ? { account } : {}),
    } : {}),
    name: `${kind}: ${r.name ?? ""}`.slice(0, 120), status: r.effective_status ?? "UNKNOWN",
    issues: [...(r.issues_info ?? []).map((i) => i.error_summary || i.error_message || ""), ...Object.values(r.ad_review_feedback?.global ?? {})].filter(Boolean).map((x) => x.slice(0, 300)),
  });
  return [...(sets.data ?? []).map((r) => one(r, "Ad set")), ...(ads.data ?? []).map((r) => one(r, "Ad"))];
}

/** Ads Meta turned down in a campaign, with its reasons and the text each one ran. */
export async function metaRejectedAds(ctx: Pick<MetaCtx, "token" | "version">, campaignId: string) {
  type Row = { id: string; name?: string; effective_status?: string; ad_review_feedback?: { global?: Record<string, string> };
    creative?: { object_story_spec?: Record<string, any> } };
  const r = await graph<{ data?: Row[] }>(ctx, `${campaignId}/ads`, { query: { fields: "id,name,effective_status,ad_review_feedback,creative{object_story_spec}", limit: "25" } });
  const all = r.data ?? [];
  return {
    activeOthers: (id: string) => all.filter((a) => a.id !== id && a.effective_status !== "DISAPPROVED" && a.effective_status !== "PAUSED").length,
    rejected: all.filter((a) => a.effective_status === "DISAPPROVED").map((a) => {
      const spec = a.creative?.object_story_spec ?? {};
      const body = spec.video_data ?? spec.link_data ?? {};
      return {
        id: a.id, name: a.name ?? "",
        reasons: Object.entries(a.ad_review_feedback?.global ?? {}).map(([k, v]) => `${k}: ${v}`.slice(0, 400)),
        headline: String(body.title ?? body.name ?? body.child_attachments?.[0]?.name ?? ""), primaryText: String(body.message ?? ""),
      };
    }),
  };
}

type InsightRow = {
  spend?: string; impressions?: string; reach?: string; clicks?: string; date_start?: string;
  actions?: { action_type: string; value: string }[];
  age?: string; gender?: string; region?: string; publisher_platform?: string; platform_position?: string;
};
function insightNumbers(row: InsightRow) {
  const leads = row.actions?.find((a) => a.action_type === "lead" || a.action_type === "onsite_conversion.lead_grouped")?.value;
  return {
    spendPaise: Math.round(Number(row.spend ?? 0) * 100), impressions: Number(row.impressions ?? 0),
    reach: row.reach != null ? Number(row.reach) : null, clicks: Number(row.clicks ?? 0), leads: Number(leads ?? 0),
  };
}

export type DailyInsight = { day: string; spendPaise: number; impressions: number; reach: number | null; clicks: number; leads: number };
export type BreakdownInsight = { dimension: "age" | "gender" | "placement" | "region" | "device" | "ad" | "hour"; value: string; spendPaise: number; impressions: number; clicks: number; leads: number };

/** Results per day between two dates (YYYY-MM-DD, inclusive), in the ad account's timezone. */
export async function metaDaily(ctx: Pick<MetaCtx, "token" | "version">, campaignId: string, since: string, until: string): Promise<DailyInsight[]> {
  const r = await graph<{ data?: InsightRow[] }>(ctx, `${campaignId}/insights`, {
    query: { fields: "spend,impressions,reach,clicks,actions", time_range: JSON.stringify({ since, until }), time_increment: "1", limit: "500" },
  });
  return (r.data ?? []).filter((x) => x.date_start).map((x) => { const n = insightNumbers(x); return { day: x.date_start!, ...n }; });
}

const META_BREAKDOWNS: { dimension: BreakdownInsight["dimension"]; breakdowns: string; label: (r: InsightRow) => string; recent?: boolean }[] = [
  { dimension: "age", breakdowns: "age", label: (r) => r.age ?? "unknown" },
  { dimension: "gender", breakdowns: "gender", label: (r) => r.gender ?? "unknown" },
  { dimension: "placement", breakdowns: "publisher_platform,platform_position", label: (r) => `${r.publisher_platform ?? "unknown"} · ${r.platform_position ?? "unknown"}` },
  { dimension: "region", breakdowns: "region", label: (r) => r.region ?? "unknown" },
  // The hour of day in the ad account's time zone (India), e.g. "7 pm", for picking the best hours.
  // Meta keeps hourly numbers for recent months only, so this split asks for the last 89 days, not all time.
  { dimension: "hour", breakdowns: "hourly_stats_aggregated_by_advertiser_time_zone", label: (r) => hourLabel((r as Record<string, string>).hourly_stats_aggregated_by_advertiser_time_zone), recent: true },
];

/**
 * A Meta object name within its 100 characters, cutting the campaign's name rather than the label:
 * the "version N" on the end is how results are matched back to each text version.
 */
export function metaName(name: string, label: string) {
  const tail = ` · ${label}`;
  return `${String(name).slice(0, Math.max(10, 100 - tail.length)).trimEnd()}${tail}`;
}

/** Renames an ad (to put its "version N" label back). */
export async function metaRenameAd(ctx: Pick<MetaCtx, "token" | "version">, adId: string, name: string) {
  await graph(ctx, adId, { body: { name: name.slice(0, 100) } });
}

/** "19:00:00 - 19:59:59" → "7 pm". */
export function hourLabel(v?: string) {
  const h = Number(String(v ?? "").slice(0, 2));
  if (!Number.isFinite(h) || !v) return "unknown";
  return h === 0 ? "12 am" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`;
}

/** All-time results split by age, gender, placement and region - one call each. */
export async function metaBreakdowns(ctx: Pick<MetaCtx, "token" | "version">, campaignId: string, onRefused?: (dimension: string, message: string) => void): Promise<BreakdownInsight[]> {
  const out: BreakdownInsight[] = [];
  const ist = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
  for (const b of META_BREAKDOWNS) {
    const when: Record<string, string> = b.recent ? { time_range: JSON.stringify({ since: ist(Date.now() - 89 * 86_400_000), until: ist(Date.now()) }) } : { date_preset: "maximum" };
    // One split Meta refuses (say, hours) mustn't cost the others; the first one still has to work.
    const r = await graph<{ data?: InsightRow[] }>(ctx, `${campaignId}/insights`, {
      query: { fields: "spend,impressions,clicks,actions", ...when, breakdowns: b.breakdowns, limit: "500" },
    }).catch((e) => {
      if (b === META_BREAKDOWNS[0]) throw e;
      console.warn(`breakdown ${b.dimension} for ${campaignId}: ${(e as Error).message}`);
      onRefused?.(b.dimension, (e as Error).message);
      return { data: [] as InsightRow[] };
    });
    for (const x of r.data ?? []) {
      const { spendPaise, impressions, clicks, leads } = insightNumbers(x);
      out.push({ dimension: b.dimension, value: b.label(x).slice(0, 120), spendPaise, impressions, clicks, leads });
    }
  }
  // Which text version did best (ads are named "... · version N").
  const perAd = await graph<{ data?: (InsightRow & { ad_name?: string })[] }>(ctx, `${campaignId}/insights`, {
    query: { fields: "ad_name,spend,impressions,clicks,actions", date_preset: "maximum", level: "ad", limit: "50" },
  });
  if ((perAd.data?.length ?? 0) > 1) {
    for (const x of perAd.data ?? []) {
      const { spendPaise, impressions, clicks, leads } = insightNumbers(x);
      const m = /version (\d+)$/.exec(x.ad_name ?? "");
      out.push({ dimension: "ad", value: m ? `Version ${m[1]}` : (x.ad_name ?? "Ad").slice(0, 120), spendPaise, impressions, clicks, leads });
    }
  }
  return out;
}

/**
 * Interests Meta allows in targeting that match a word (also the approved list under the housing
 * category). Uses Topsqill's own token; the member never needs a Meta login.
 */
export async function metaInterestSearch(ctx: Pick<MetaCtx, "token" | "version">, q: string) {
  const r = await graph<{ data?: { id: string | number; name: string; path?: string[]; audience_size_lower_bound?: number; audience_size_upper_bound?: number }[] }>(ctx, "search", {
    query: { type: "adinterest", q: q.slice(0, 60), limit: "12", locale: "en_US" },
  });
  return (r.data ?? []).map((x) => ({ id: String(x.id), name: x.name, path: x.path ?? [],
    audience: x.audience_size_upper_bound ?? null }));
}

/* ------------------------------- Audiences ------------------------------- */

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
/** Meta's normalisation: email trimmed + lowercased; phone digits only with country code, no leading zeros. */
export function hashContact(c: { phone?: string | null; email?: string | null }): [string, string] | null {
  const email = (c.email ?? "").trim().toLowerCase();
  let phone = (c.phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (phone.length === 10) phone = `91${phone}`;
  const e = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? sha(email) : "";
  const p = phone.length >= 11 && phone.length <= 15 ? sha(phone) : "";
  return e || p ? [e, p] : null;
}

/** A customer-list audience on Topsqill's ad account (empty; people are added with metaAudienceUpload). */
/**
 * People who opened a lead form and closed it without sending it (Facebook and Instagram), over up to
 * the last 90 days: Meta's engagement audience for lead ads.
 */
export async function metaCreateFormDropoffs(ctx: MetaCtx, name: string, formId: string, days = 90) {
  const rule = (type: string) => ({
    event_sources: [{ id: formId, type }], retention_seconds: Math.min(Math.max(days, 1), 90) * 86400,
    filter: { operator: "and", filters: [{ field: "event", operator: "eq", value: "lead_generation_dropoff" }] },
  });
  return graph<{ id: string }>(ctx, `act_${ctx.adAccountId}/customaudiences`, { body: {
    name: name.slice(0, 100), prefill: 1, rule: JSON.stringify({ inclusions: { operator: "or", rules: [rule("lead"), rule("ig_lead_generation")] } }),
  } });
}

export async function metaCreateCustomerList(ctx: MetaCtx, name: string, description: string) {
  return graph<{ id: string }>(ctx, `act_${ctx.adAccountId}/customaudiences`, { body: {
    name: name.slice(0, 100), subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY", description: description.slice(0, 100),
  } });
}

/**
 * Replaces the audience's people with these (already hashed) contacts, in batches of 10,000 that
 * share one session. Replacing (not adding) means people who are no longer leads drop out.
 */
export async function metaAudienceUpload(ctx: Pick<MetaCtx, "token" | "version">, audienceId: string, rows: [string, string][]) {
  const sessionId = Math.floor(Math.random() * 1e15);
  const batches = Math.max(Math.ceil(rows.length / 10_000), 1);
  let received = 0;
  for (let i = 0; i < batches; i++) {
    const r = await graph<{ num_received?: number }>(ctx, `${audienceId}/usersreplace`, { body: {
      session: { session_id: sessionId, batch_seq: i + 1, last_batch_flag: i === batches - 1, estimated_num_total: rows.length },
      payload: { schema: ["EMAIL", "PHONE"], data: rows.slice(i * 10_000, (i + 1) * 10_000) },
    } });
    received = r.num_received ?? received;
  }
  return { received };
}

/** A lookalike of one of the member's audiences: the 1-10% of people in India most like them. */
export async function metaCreateLookalike(ctx: MetaCtx, name: string, originId: string, ratioPct: number) {
  const ratio = Math.min(Math.max(Math.round(ratioPct), 1), 10) / 100;
  // Until v27 Meta needs the country on the lookalike itself; from v27 it comes from the ad set.
  const major = Number(/^v(\d+)/.exec(ctx.version)?.[1] ?? 0);
  return graph<{ id: string }>(ctx, `act_${ctx.adAccountId}/customaudiences`, { body: {
    name: name.slice(0, 100), subtype: "LOOKALIKE", origin_audience_id: originId,
    lookalike_spec: major && major < 27 ? { ratio, country: "IN" } : { ratio },
  } });
}

/** Whether Meta has finished building the audience. */
export async function metaAudienceStatus(ctx: Pick<MetaCtx, "token" | "version">, audienceId: string) {
  const r = await graph<{ delivery_status?: { code?: number; description?: string }; operation_status?: { code?: number; description?: string } }>(ctx, audienceId, {
    query: { fields: "delivery_status,operation_status" },
  });
  return { ready: r.delivery_status?.code === 200, note: r.delivery_status?.code === 200 ? null : (r.operation_status?.description || r.delivery_status?.description || null) };
}

export async function metaDeleteAudience(ctx: Pick<MetaCtx, "token" | "version">, audienceId: string) {
  await graph(ctx, audienceId, { method: "DELETE" });
}

/** Facebook languages matching a word (e.g. "hindi"), for language targeting. */
export async function metaLocaleSearch(ctx: Pick<MetaCtx, "token" | "version">, q: string) {
  const r = await graph<{ data?: { key: number; name: string }[] }>(ctx, "search", { query: { type: "adlocale", q: q.slice(0, 40), limit: "10" } });
  return (r.data ?? []).map((x) => ({ key: Number(x.key), name: x.name }));
}

/** A lead someone submitted on one of our forms (from the Page webhook). */
export async function metaLead(ctx: Pick<MetaCtx, "token" | "version">, leadgenId: string) {
  const r = await graph<{ id: string; created_time: string; form_id?: string; campaign_id?: string; ad_id?: string; field_data?: { name: string; values: string[] }[] }>(ctx, leadgenId, {
    query: { fields: "id,created_time,form_id,campaign_id,ad_id,field_data" },
  });
  const f = Object.fromEntries((r.field_data ?? []).map((x) => [x.name.toLowerCase(), x.values?.[0] ?? ""]));
  const known = new Set(["full_name", "name", "phone_number", "phone", "email", "timeline"]);
  const answers = Object.fromEntries(Object.entries(f).filter(([k, v]) => !known.has(k) && v));
  return { id: r.id, formId: r.form_id ?? null, campaignId: r.campaign_id ?? null, name: f.full_name || f.name || "", phone: f.phone_number || f.phone || "", email: f.email || "", timeline: f.timeline || "", answers };
}

/* ------------------------- Conversion Leads (CRM) ------------------------- */

/**
 * One CRM stage event for a lead from a Meta lead form, in Meta's Conversion Leads format. Built as
 * text because Meta wants `lead_id` as a JSON number and a 16-17 digit id doesn't survive a JS number.
 */
export function crmEventBody(e: { eventName: string; eventTime: Date; metaLeadId: string; phone?: string | null; email?: string | null; testCode?: string }) {
  if (!/^\d{10,20}$/.test(e.metaLeadId)) throw new MetaError("Meta: that lead has no valid Facebook lead id.");
  const h = hashContact({ phone: e.phone, email: e.email });
  const user = [`"lead_id":${e.metaLeadId}`, ...(h?.[0] ? [`"em":[${JSON.stringify(h[0])}]`] : []), ...(h?.[1] ? [`"ph":[${JSON.stringify(h[1])}]`] : [])];
  const event = `{"event_name":${JSON.stringify(e.eventName)},"event_time":${Math.floor(e.eventTime.getTime() / 1000)},"action_source":"system_generated",`
    + `"user_data":{${user.join(",")}},"custom_data":{"event_source":"crm","lead_event_source":"Topsqill"}}`;
  return `{"data":[${event}]${e.testCode ? `,"test_event_code":${JSON.stringify(e.testCode)}` : ""}}`;
}

/** Sends one CRM event to Topsqill's CRM dataset. */
export async function metaSendCrmEvent(ctx: Pick<MetaCtx, "token" | "version">, datasetId: string, body: string) {
  return graph<{ events_received?: number; fbtrace_id?: string }>(ctx, `${datasetId}/events`, { raw: body });
}


// ---- One ad account per advertiser, and ads under the advertiser's own Page ----------------------

type Tok = Pick<MetaCtx, "token" | "version">;
export type MetaBilling = "none" | "empty" | "ok" | "unknown";
export type MetaAccountState = { id: string; name: string; currency: string; active: boolean; statusCode: number; billing: MetaBilling; prepaid: boolean; spentPaise: number; businessId: string | null };
type RawAccount = { id?: string; name?: string; currency?: string; account_status?: number; funding_source?: string; funding_source_details?: { display_string?: string }; is_prepay_account?: boolean; spend_cap?: string; amount_spent?: string; business?: { id?: string } };
const ACCOUNT_FIELDS = "id,name,currency,account_status,funding_source,funding_source_details,is_prepay_account,spend_cap,amount_spent,business";

/** Can this account pay for ads? "none" = no payment method; "empty" = its prepaid money or spending limit is used up. */
export function billingOf(a: RawAccount): MetaBilling {
  const cap = Number(a.spend_cap ?? 0), spent = Number(a.amount_spent ?? 0);
  if (!a.funding_source) return "none";
  if (cap > 0 && spent >= cap) return "empty";
  if (a.is_prepay_account && /\(\D*0(?:\.0+)?\s*[A-Z]{3}\)/.test(a.funding_source_details?.display_string ?? "")) return "empty";
  return "ok";
}
const accountState = (a: RawAccount): MetaAccountState => ({
  id: String(a.id ?? "").replace(/^act_/, ""), name: a.name ?? "", currency: a.currency ?? "", active: a.account_status === 1, statusCode: a.account_status ?? 0,
  billing: billingOf(a), prepaid: !!a.is_prepay_account, spentPaise: Number(a.amount_spent ?? 0), businessId: a.business?.id ?? null,
});
export const metaAccountState = async (ctx: Tok, id: string) => accountState(await graph<RawAccount>(ctx, `act_${id}`, { query: { fields: ACCOUNT_FIELDS } }));

/** Every item of a paged list (Meta gives them in pages). */
async function all<T>(ctx: Tok, path: string, fields: string): Promise<T[]> {
  const out: T[] = [];
  let after = "";
  for (let i = 0; i < 40; i++) {
    const r = await graph<{ data?: T[]; paging?: { next?: string; cursors?: { after?: string } } }>(ctx, path, { query: { fields, limit: "100", ...(after ? { after } : {}) } });
    out.push(...(r.data ?? []));
    after = r.paging?.cursors?.after ?? "";
    if (!r.paging?.next || !after) break;
  }
  return out;
}

/** Topsqill's Meta business (the owner of its main ad account) and the system user behind the token. */
export async function metaHome(ctx: Tok & { adAccountId: string }) {
  const [a, me] = await Promise.all([
    graph<{ business?: { id?: string } }>(ctx, `act_${ctx.adAccountId}`, { query: { fields: "business" } }),
    graph<{ id: string }>(ctx, "me", { query: { fields: "id" } }),
  ]);
  if (!a.business?.id) throw new MetaError("Meta: Topsqill's ad account doesn't belong to a Meta business.");
  return { businessId: a.business.id, systemUserId: me.id };
}
export const metaOwnedAccounts = async (ctx: Tok, businessId: string) => (await all<RawAccount>(ctx, `${businessId}/owned_ad_accounts`, ACCOUNT_FIELDS)).map(accountState);

export async function metaCreateAccount(ctx: Tok, businessId: string, name: string) {
  const r = await graph<{ id?: string; account_id?: string }>(ctx, `${businessId}/adaccount`, { body: {
    name: name.slice(0, 100), currency: "INR", timezone_id: 71 /* Asia/Kolkata */, end_advertiser: "NONE", media_agency: "NONE", partner: "NONE",
  } });
  const id = String(r.account_id ?? r.id ?? "").replace(/^act_/, "");
  if (!id) throw new MetaError("Meta didn't return the new ad account.");
  return id;
}
export const metaRenameAccount = (ctx: Tok, id: string, name: string) => graph(ctx, `act_${id}`, { body: { name: name.slice(0, 100) } });

const FULL = ["MANAGE", "ADVERTISE", "ANALYZE"];
/**
 * A new account starts with nobody on it, not even the token that made it. Topsqill's system user must
 * get in; the people who manage the main account are added too, so an admin can open its billing page.
 */
export async function metaStaffAccount(ctx: Tok & { adAccountId: string }, home: { businessId: string; systemUserId: string }, id: string) {
  await graph(ctx, `act_${id}/assigned_users`, { body: { user: home.systemUserId, tasks: FULL, business: home.businessId } });
  const people = await graph<{ data?: { id: string; tasks?: string[] }[] }>(ctx, `act_${ctx.adAccountId}/assigned_users`, { query: { business: home.businessId, fields: "id,tasks" } }).catch(() => null);
  for (const p of people?.data ?? []) {
    if (p.id === home.systemUserId || !p.tasks?.includes("MANAGE")) continue;
    await graph(ctx, `act_${id}/assigned_users`, { body: { user: p.id, tasks: FULL, business: home.businessId } }).catch(() => null);
  }
}

/** What Topsqill asks for on a member's Page: advertise, see results, and receive the lead forms sent in. Never posting. */
export const PAGE_TASKS = ["ADVERTISE", "ANALYZE", "MODERATE"];
/** Asks the Page's admins to let Topsqill advertise for it; they approve it in Facebook. */
export const metaRequestPage = (ctx: Tok, businessId: string, pageId: string) =>
  graph<{ access_status?: string }>(ctx, `${businessId}/client_pages`, { body: { page_id: pageId, permitted_tasks: PAGE_TASKS } });
/** Where a Page stands with Topsqill's Meta business. */
export async function metaPageAccess(ctx: Tok, businessId: string, pageId: string): Promise<"owned" | "client" | "pending" | "none"> {
  const has = (xs: { id: string }[]) => xs.some((x) => x.id === pageId);
  if (has(await all<{ id: string }>(ctx, `${businessId}/client_pages`, "id"))) return "client";
  if (has(await all<{ id: string }>(ctx, `${businessId}/owned_pages`, "id"))) return "owned";
  const pending = await all<{ page?: { id?: string } }>(ctx, `${businessId}/pending_client_pages`, "page{id}");
  return pending.some((x) => x.page?.id === pageId) ? "pending" : "none";
}
export const metaStaffPage = (ctx: Tok, home: { businessId: string; systemUserId: string }, pageId: string) =>
  graph(ctx, `${pageId}/assigned_users`, { body: { user: home.systemUserId, tasks: PAGE_TASKS, business: home.businessId } });
/** Gives Topsqill's access to a member's Page back. Only ever called for a client's Page, never Topsqill's own. */
export const metaReleasePage = (ctx: Tok, businessId: string, pageId: string) => graph(ctx, `${businessId}/pages`, { method: "DELETE", query: { page_id: pageId } });
/** Lets another of the same advertiser's ad accounts use an audience. */
export const metaShareAudience = (ctx: Tok, audienceId: string, accountId: string) => graph(ctx, `${audienceId}/adaccounts`, { body: { adaccounts: [accountId] } });
