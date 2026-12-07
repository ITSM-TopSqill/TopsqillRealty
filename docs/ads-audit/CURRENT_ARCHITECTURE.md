# Current Architecture — Advertising

Audit date: 2026-12-05. Scope: everything that creates, runs, measures or advises on paid ads. No code was changed to produce this document. A whole-platform audit from earlier work is in `docs/AUDIT.md`; parts of it are now out of date (it still describes two separate campaign systems).

## 1. The one decision that shapes everything

**Today Topsqill runs ads for its members on Topsqill's own Meta ad account and Google Ads account ("managed ads").** Members never connect an ad account. They pay into a Topsqill wallet (Razorpay); an admin approves each campaign; the platform creates it on Topsqill's accounts and charges the wallet as it spends.

The master prompt describes the opposite model: **customers connect their own Meta Business portfolios and ad accounts** (and agencies manage many). Both models are legitimate and can coexist, but they differ in billing, permissions, Meta App Review, liability and data ownership. See `IMPLEMENTATION_ROADMAP.md` §1 — this needs a product decision before building.

## 2. Components

```
topsqill-web (Next.js, Vercel)                      topsqill-backend (NestJS + Fastify, VPS)
  /my-business/[id]?tab=campaigns  ─┐                 src/campaigns/   build: plan, creatives, forecast, insights, evolution, assistant
  /campaigns/new  (studio)          ├─ /api/proxy ──▶ src/ads/         launch, sync, wallet, review, Meta/Google/Razorpay clients
  /campaigns/[id] (detail, RunAds) ─┘                 src/competitive-intelligence/  research → strategy → creative concepts (+autonomous)
  /admin/ads, /admin/campaigns                        src/integrations/  provider capability registry; member IG/FB media import; WhatsApp
  /wallet                                             worker/campaign-sync.ts  every 15 min: pull stats, charge wallet, auto-shift budget, end
                                                      worker/ (BullMQ)  notifications, stale-lead nudges, competitor monitor
Webhooks (via Vercel https rewrite → API):  /v1/ads/meta/webhook (leadgen), /v1/payments/razorpay/webhook
```

## 3. Campaign lifecycle (as implemented)

1. **Build (draft)** — `CampaignsService.create()` (`src/campaigns/campaigns.service.ts`):
   - Property listing → `planner.ts` (personas, pincodes, channels, keywords, deterministic forecast) + AI creatives (Claude, with rules fallback).
   - Business listing → `createFromBusinessListing()`: listing's photos, industry CTA, AI copy held to platform limits (`business-creatives.ts`), sector-benchmark forecast.
   - Photo/video with no listing → `createFromCreative()`.
   - Every campaign belongs to a business (`campaigns.business_id`, migration 0049).
2. **Submit** — `AdsService.submit()` (`src/ads/ads.service.ts`): checks readiness (`adsInfo`), sets budget + fee aside from the wallet (ledger hold), status `review`.
3. **Approve** — admin, `/admin/campaigns` → `AdsService.decide()`. Reject releases the hold.
4. **Launch** — `launchCampaign()` (`src/ads/runner.ts`): per platform, one `campaign_deliveries` row; Meta: lead form → campaign → ad set → creative → ad, all created PAUSED then switched on; Google: one responsive search ad campaign.
5. **Run** — `worker/campaign-sync.ts` every 15 min → `syncCampaign()`: pulls spend/impressions/clicks/leads, charges the wallet (`ledger.ts`), opt-in `maybeOptimizeBudget()` (shift daily budget toward the cheaper platform, max once/20h), ends at budget/date.
6. **Leads** — Meta leadgen webhook → `metaLeadWebhook()` → `LeadsService.capture()` on the campaign's business board, `leads.campaign_id` set. Site enquiries arriving with `?ad=` are credited too.
7. **Advise** — `insights.ts` (rule-based alerts/suggestions, stored in `campaign_recommendations`, approve/reject), `evolution.service.ts` (AI redesign → new draft), marketing assistant (read-only tools).

## 4. Credentials and configuration

| What | Where |
|---|---|
| Ad account id, Page id, IG id, API version, radius, housing flag, webhook verify word, Google customer ids, Razorpay key id, fee/GST/minimums | `app_settings` row `ads` (Admin → Ads), `src/ads/settings.ts` |
| Meta system-user token, Google developer token + OAuth, Razorpay secrets | Server env `ADS_*` (or Google Secret Manager when `GCP_PROJECT_ID` is set), `src/ads/secrets.ts` |
| Member Facebook/Instagram connect (media import only, not ads) | `META_APP_ID/SECRET`, `INSTAGRAM_APP_ID/SECRET` env; `facebook_accounts`, `instagram_accounts` tables |

## 5. Process model and reliability

- API and worker are separate pm2 processes (`topsqill-api`, `topsqill-worker`) on one Hostinger VPS (since 2026-11-27; the old Google Cloud Run setup in `cloudbuild.yaml` is retired); Redis + BullMQ for jobs; PostgreSQL.
- Meta/Google calls are plain `fetch` with no retry, no backoff and no rate-limit header handling (`src/ads/meta.ts` `graph()`).
- Launch is idempotent per platform (skips a delivery already `live`); partial Meta ids are saved step by step to `campaign_deliveries.external`.
- Tenancy is per member (`owner_id`) and per business (`business_id`); there is no workspace/organisation/agency layer and no database row-level security.
