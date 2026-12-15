import type { Q } from "./db";

/**
 * Admin-editable settings for managed ads, wallets and invoices (Admin → Ads).
 * Nothing secret lives here: tokens and keys are in Secret Manager.
 */
export type AdsSettings = {
  enabled: boolean;
  feePct: number;            // Topsqill's fee on top of ad spend, in percent
  gstPct: number;            // GST charged on wallet top-ups
  minTopupInr: number;
  minCampaignInr: number;
  meta: { adAccountId: string; pageId: string; instagramUserId: string; housingCategory: boolean; apiVersion: string; radiusKm: number; webhookVerifyToken: string;
    /** Conversion Leads: the CRM dataset that lead stages are sent to (empty = off), and Events Manager's test code while trying it. */
    crmDatasetId: string; crmTestEventCode: string;
    /** Test launches: campaigns are built on Meta but left paused (no spend, nothing shown), to check the whole flow safely. */
    testLaunch: boolean };
  google: { customerId: string; loginCustomerId: string; apiVersion: string; radiusKm: number };
  /** LinkedIn ads: Topsqill's ad account and LinkedIn page, the account's currency, and the most paid per click. */
  linkedin: { adAccountId: string; organizationId: string; apiVersion: string; currency: string; maxCpcInr: number; maxCpcCeilingInr: number };
  razorpay: { keyId: string };
  business: { name: string; gstin: string; address: string; stateCode: string; sac: string; email: string; phone: string; supportHours: string; grievanceName: string };
};

export const DEFAULT_ADS: AdsSettings = {
  enabled: false, feePct: 0, gstPct: 18, minTopupInr: 2000, minCampaignInr: 5000,
  meta: { adAccountId: "", pageId: "", instagramUserId: "", housingCategory: false, apiVersion: "v25.0", radiusKm: 10, webhookVerifyToken: "", crmDatasetId: "", crmTestEventCode: "", testLaunch: false },
  google: { customerId: "", loginCustomerId: "", apiVersion: "v24", radiusKm: 10 },
  linkedin: { adAccountId: "", organizationId: "", apiVersion: "202611", currency: "INR", maxCpcInr: 150, maxCpcCeilingInr: 400 },
  razorpay: { keyId: "" },
  business: { name: "Topsqill", gstin: "", address: "", stateCode: "", sac: "", email: "", phone: "", supportHours: "Monday to Saturday, 10 am to 7 pm IST", grievanceName: "" },
};

const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/** Merges what's stored over the defaults, and tidies ids (Meta "act_123" → "123", Google "123-456-7890" → "1234567890"). */
export function normaliseAds(v: Partial<AdsSettings> | null | undefined): AdsSettings {
  const s = { ...DEFAULT_ADS, ...(v ?? {}) } as AdsSettings;
  s.meta = { ...DEFAULT_ADS.meta, ...(v?.meta ?? {}) };
  s.google = { ...DEFAULT_ADS.google, ...(v?.google ?? {}) };
  s.linkedin = { ...DEFAULT_ADS.linkedin, ...(v?.linkedin ?? {}) };
  s.linkedin.adAccountId = digits(s.linkedin.adAccountId);
  s.linkedin.organizationId = digits(s.linkedin.organizationId);
  s.linkedin.apiVersion = /^\d{6}$/.test(String(s.linkedin.apiVersion)) ? String(s.linkedin.apiVersion) : DEFAULT_ADS.linkedin.apiVersion;
  s.linkedin.currency = /^[A-Z]{3}$/.test(String(s.linkedin.currency ?? "").toUpperCase()) ? String(s.linkedin.currency).toUpperCase() : "INR";
  s.linkedin.maxCpcInr = Math.min(Math.max(Math.round(Number(s.linkedin.maxCpcInr) || 150), 20), 5000);
  // How high AI optimisation may raise the most paid per click; never below the starting bid.
  s.linkedin.maxCpcCeilingInr = Math.min(Math.max(Math.round(Number(s.linkedin.maxCpcCeilingInr) || 400), s.linkedin.maxCpcInr), 5000);
  s.razorpay = { ...DEFAULT_ADS.razorpay, ...(v?.razorpay ?? {}) };
  s.business = { ...DEFAULT_ADS.business, ...(v?.business ?? {}) };
  s.meta.adAccountId = digits(s.meta.adAccountId);
  s.meta.pageId = digits(s.meta.pageId);
  s.meta.instagramUserId = digits(s.meta.instagramUserId);
  s.meta.crmDatasetId = digits(s.meta.crmDatasetId);
  s.meta.crmTestEventCode = String(s.meta.crmTestEventCode ?? "").trim().slice(0, 40);
  s.meta.testLaunch = s.meta.testLaunch === true;
  s.google.customerId = digits(s.google.customerId);
  s.google.loginCustomerId = digits(s.google.loginCustomerId);
  s.feePct = Math.min(Math.max(Number(s.feePct) || 0, 0), 50);
  s.gstPct = Math.min(Math.max(Number(s.gstPct) || 0, 0), 28);
  s.minTopupInr = Math.max(Number(s.minTopupInr) || 0, 100);
  s.minCampaignInr = Math.max(Number(s.minCampaignInr) || 0, 500);
  s.meta.radiusKm = Math.min(Math.max(Number(s.meta.radiusKm) || 10, 1), 80);
  s.google.radiusKm = Math.min(Math.max(Number(s.google.radiusKm) || 10, 1), 80);
  return s;
}

let cached: { s: AdsSettings; at: number } | null = null;
export async function loadAds(q: Q): Promise<AdsSettings> {
  if (cached && Date.now() - cached.at < 30_000) return cached.s;
  const [row] = await q<{ value: Partial<AdsSettings> }>("select value from app_settings where key = 'ads'");
  const s = normaliseAds(row?.value);
  cached = { s, at: Date.now() };
  return s;
}
export function forgetAds() { cached = null; }
