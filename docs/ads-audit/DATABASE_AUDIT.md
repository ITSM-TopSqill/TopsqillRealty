# Database Audit — Advertising

Source of truth: `topsqill-backend/src/db/schema.ts` and hand-written migrations `topsqill-backend/drizzle/0001…0049_*.sql` (applied by `src/db/migrate.ts`, one transaction per file). There are **no foreign keys anywhere**; integrity is enforced in application code. 63 tables in total.

## Tables that exist and are used

| Table | Purpose | Key columns | Notes |
|---|---|---|---|
| `campaigns` | One campaign (draft → review → active → completed) | owner_id, **business_id**, listing_id / business_listing_id / project_id, goal, budget_inr, days, status, plan, creatives, forecast, platforms, media_ids, hold/charged paise, spend/leads/qualified/clicks/impressions counters, auto_optimize, optimize_note, review fields, ends_at | Platform-agnostic; one row covers Meta + Google. Campaign-level only — no ad set or ad entities. |
| `campaign_deliveries` | One row per platform per campaign | campaign_id, platform, external_campaign_id, **external** (jsonb: formId, campaignId, adsetId, creativeId, adId, videoId), stats (jsonb), spend_paise, daily_budget_paise, status, error, synced_at | Holds every Meta object id. Stats are a single all-time snapshot, not a time series. |
| `campaign_recommendations` | Rule-based alerts/suggestions | kind, category, title, why, evidence, diagnosis, action, impact, confidence, risk, approval, priority, payload, status | Already matches the prompt's "observation → evidence → recommendation → approval" shape. |
| `campaign_evolutions` | AI redesign proposals per campaign | changes, versions, decisions | Approving creates a new draft, never edits live. |
| `generic_campaigns` | Draft "marketing plans" (objective, conversion event, budget) | business_id, business_listing_id | Never launches; plan-only. |
| `leads` (+ `lead_activities`) | CRM | business_id, campaign_id, stage, score, qualified, source | Ad leads attributed by `campaign_id`. |
| `wallets`, `wallet_txns`, `payments` | Prepaid ad wallet, holds, charges, refunds, GST invoices | | Idempotent Razorpay handling. |
| `app_settings` (`key='ads'`, `key='ai'`) | Admin config | jsonb | No secrets stored here. |
| `audit_log` | Admin/system actions | actor_id, action, target | Used for admin decisions; campaign changes by members are not logged here. |
| `ai_usage` | Every AI call: model, tokens, ms, ok | | Cost tracking per feature. |
| Competitive intelligence (12 tables) | competitors, watches, creative/landing analyses, market gaps, strategies, creative concepts, audience strategies, creative-intelligence analyses, autonomous growth runs | | All owner/business scoped. |
| `customer_segments` | Saved first-party CRM segments | | Not pushed to Meta as custom audiences. |

## Tables that exist but are unused

| Table | Status | Note |
|---|---|---|
| `ad_accounts` (owner_id, platform, account_id, account_name, **secret_ref**, status, last_checked_at) | **BACKEND_ONLY / unused** — only counted on the admin dashboard | Designed for members connecting their own ad accounts, storing a pointer to the token (never the token). This is the natural base for "bring your own Meta account" rather than a new table. |

## What the prompt needs that has no table today

| Needed for | Gap | Recommendation |
|---|---|---|
| Workspaces / agencies / multiple portfolios | No organisation or membership tables | Add `workspaces` + `workspace_members` (role) and a `workspace_id` on businesses; keep `owner_id` for back-compat. |
| Multiple ad sets / ads per campaign | Campaign = one ad set + one ad per platform, ids in jsonb | Add `ad_sets` and `ads` tables keyed to `campaign_deliveries` only when multi-ad-set editing is built; until then jsonb ids suffice. |
| Performance history / trends | Only an all-time snapshot | Add `campaign_insights_daily` (delivery_id, date, spend, impressions, clicks, leads, actions jsonb) — needed by any optimisation agent. |
| Automation rules and execution history | Only `auto_optimize` boolean + `optimize_note` | Add `automation_policies` (guardrails per business/campaign) and `agent_actions` (proposed/approved/executed/rolled-back, before/after, actor) — the execution history the prompt asks for. |
| Pixel / Conversions API / datasets | None | `tracking_datasets` (platform, dataset_id, secret_ref) when CAPI is built. |
| Custom/lookalike audiences synced to Meta | `customer_segments` exists locally only | Add external audience id columns to `customer_segments` rather than a new table. |
| Catalogue | None | Only if e-commerce becomes a priority. |

## Risks

- No foreign keys: deletes rely on application cleanup (handled for campaigns' owners in recent work, but new tables should be designed with the same care).
- `campaign_deliveries.external` as jsonb is fine for one ad set/ad; it becomes a liability once members can edit multiple ad sets — that is the point to add proper tables.
