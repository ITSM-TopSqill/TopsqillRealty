# Implementation Roadmap (proposed — nothing built yet)

Principle: extend, don't rebuild. Every phase keeps the guided studio, wallet, approval flow and lead routing working (see the "must not break" list in `FUNCTIONALITY_GAP_ANALYSIS.md` §3).

## 1. Decisions needed first

| # | Decision | Recommendation |
|---|---|---|
| D1 | Managed ads only, bring-your-own Meta account only, or both? | **Decided 2026-12-05: Topsqill's account only.** Every member's ads run on Topsqill's own Meta/Google accounts, paid from the Topsqill wallet, approved by an admin. No customer ad-account connection, no Meta App Review for ads scopes. |
| D2 | Guided studio vs. Ads Manager parity | Guided studio stays the default; add an **Advanced** panel per campaign that exposes ad set/ad settings progressively. |
| D3 | How much autonomy | Start with approve-every-change; allow auto-execute only for actions a business opts into, with numeric guardrails (e.g. max ±20% budget/day, spend ceiling, pause-only). |
| D4 | Rest of the master prompt | Section 4 (AI agents) onwards was cut off at "Required"; it is needed to finalise phases 5–6. |

## 2. Phases

**Phase 0 — Make what exists real (days, no new product surface)**
- ✅ Fix B1: drop location exclusions when the Housing category is on (and tell the member on the form). Non-property businesses are never put under Housing rules even when the setting is on.
- Configure Meta (system user, ad account, Page, leadgen webhook) and Razorpay test mode; run one ₹3–6k test campaign end to end.
- ✅ Retries with backoff in `graph()` for Meta rate-limit codes, transient errors and 5xx; reads also retry dropped connections, creates never do (no duplicates). Still to do: alert admin on repeated sync failures.
- ✅ Member FB connect, media inbox and WhatsApp read one `GRAPH_VERSION` (override with `META_GRAPH_VERSION`). Still to do: move ads v25 → v26 before Feb 2027 (Admin → Ads → API version).

**Phase 1 — Measurement foundation (needed by every agent)** — ✅ built 2026-12-05
- ✅ `campaign_insights_daily` (migration 0050): spend, impressions, reach, clicks, leads per platform per day; each 15-min sync refreshes the last 7 days (backfills since launch, max 90 days, the first time).
- ✅ `campaign_insight_breakdowns`: all-time split by age, gender, placement, region (Meta) and device (Google), refreshed every 6 hours.
- ✅ `GET /v1/campaigns/:id/performance`, "Day by day" section on the campaign page, and a `campaign_daily_trend` tool for the marketing assistant.
- ✅ Property-listing enquiries were already credited from `?ad=` ("Contact seller" passes it) — the audit was wrong on this.
- Later: per-ad-set/ad reading once a campaign has several; a final sync for the last day after a campaign ends.

**Phase 2 — Dropped (D1: Topsqill's account only).** Workspaces/agency roles are not planned; `ad_accounts` stays unused.

**Phase 3 — Ads Manager depth, progressively**
- ✅ Slice 1 (2026-12-05): per-campaign **Advanced settings** (`campaigns.advanced`, migration 0051; `src/campaigns/advanced.ts`): objective Leads / Traffic / Awareness, higher-intent lead form (`is_optimized_for_quality`), `QUALITY_LEAD`, age/gender (dropped under Housing), interests via Meta targeting search, Advantage+ audience (auto-off when the member narrows the audience), manual placements (no IG Explore), cost cap (not for Awareness). Shown to admins in the review queue. Defaults are byte-for-byte the old launch. REQUIRES_META_API_VALIDATION on first real launch: Traffic/Awareness ad set fields, cost cap with lead ads.
- ✅ Slice 2: budget type (daily / lifetime), start date (approved campaigns wait as `scheduled`; the worker launches them on the day, India time), ad hours via `adset_schedule` + `pacing_type: day_parting` (lifetime only), language targeting (`locales`, searched via `adlocale`), frequency cap for reach, and a full lead-form editor (intro `context_card`, extra standard fields, up to 3 own questions, thank-you text, Call button). Own answers land on the lead as a note. REQUIRES_META_API_VALIDATION: day parting rule, `locales` field.
- ✅ Slice 3: text versions — up to 5 headline/text pairs, each its own creative + ad in the one ad set (Meta's documented multi-text route, `asset_feed_spec`, isn't documented for lead ads), with per-version results on the campaign page; Meta AI touch-ups per feature via `degrees_of_freedom_spec.creative_features_spec` (OPT_IN/OPT_OUT; generative picture features deliberately excluded). REQUIRES_META_API_VALIDATION: which features Meta accepts per format (ineligible opt-ins are dropped silently).
- ✅ Slice 4: **audiences from the CRM** (`ad_audiences`, migration 0052; `src/ads/audiences.service.ts`, `/v1/audiences`): a member builds a customer list from their own leads (by stage, qualified only, one business), sent to Meta only as SHA-256 hashes after the member confirms consent; 1% lookalikes once a list has 100+ people; each audience can be used to show ads only to them or to keep them out (`custom_audiences` / `excluded_custom_audiences`, Advantage+ audience off when included). Under Housing, lookalikes are dropped. One-time admin step: accept Meta's Custom Audience Terms on Topsqill's ad account.
- ✅ Slice 5: **running campaigns**: add money and/or days while live or paused (`POST /v1/campaigns/:id/add-budget`; the extra plus fee is set aside first, split across platforms in the current proportion, each daily budget reset to last until the new end; Meta ad set `daily_budget`/`lifetime_budget` + `end_time`, Google daily budget), pause/restart one text version's ad (`POST :id/versions/:n`, at least one keeps running), and Duplicate any campaign into a new draft (`POST :id/duplicate`, start date dropped). REQUIRES_META_API_VALIDATION: raising a lifetime budget and moving `end_time` on a running ad set.
- Next slices: click-to-WhatsApp (needs a decision: on the managed model the chat lands on Topsqill's WhatsApp), retargeting audiences (site visitors / video viewers) once the Pixel is in (Phase 4). Click-to-WhatsApp needs a decision: on the managed model the chat would land on Topsqill's WhatsApp, not the member's.
- Objectives beyond Leads (Traffic, Sales, Engagement, Awareness), campaign budget / lifetime budget / spend cap, bid strategies (cost cap, bid cap, min ROAS).
- Audience: age/gender/language (respecting special ad category rules), interests via targeting search, custom audiences from `customer_segments`, lookalikes, retargeting.
- Placements: Advantage+ or manual (no IG Explore on v26).
- Creatives: multiple headlines/texts (flexible ads), Advantage+ creative feature opt-ins via `creative_features_spec` (validate write path first), collection.
- Click-to-WhatsApp ads (reusing the WhatsApp integration) — high value in India.
- Editable ad sets/ads tables once more than one exists per campaign.

**⏸ Status 2026-12-07: building is paused until the first real campaigns run.** Done and kept: Phases 0, 1, 3 (slices 1–5) and 4 slice 1. Before more features: deploy, connect Meta (Admin → Ads → Check connections must show “Ready to run ads”), run one default and one advanced campaign on a small budget, and fix whatever Meta rejects (every REQUIRES_META_API_VALIDATION note above). Parked until then: the rest of Phase 4 (browser Pixel, retargeting, deal value/ROAS, split tests, catalogues), Phase 5 (needs real campaign data and §4 of the brief) and Phase 6 (needs scale). Click-to-WhatsApp waits on a product decision.

- ✅ Go-live readiness (2026-12-07): Admin → Ads → Check connections is a checklist (`src/ads/readiness.ts`) with the fix for each item: Meta token (code 190 = expired/revoked), token permissions, ad account status/currency (INR)/time zone, Custom Audience terms (`tos_accepted`), Page access, lead ads terms (`leadgen_tos_accepted`), Page subscribed to `leadgen` (one-click “Subscribe the Page”), leads webhook (last form lead seen), Instagram account, CRM dataset, Google account/currency, Razorpay keys and webhook. Each sync records the platform's last good sync and error (`app_settings.ads_health`); admins are alerted when a platform fails for over an hour, or at once for a dead token, at most once a day.

**Phase 4 — Conversion data**
- ✅ Slice 1 (2026-12-06): **Conversion Leads** (`conversion_events`, migration 0053; `src/ads/conversions.ts`): a lead from a Meta lead form is sent to Topsqill's CRM dataset as "Lead", and each later CRM stage as "Contacted" / "Site Visit" / "Negotiation" / "Converted" (`action_source: system_generated`, raw `lead_id`, hashed email/phone, `event_source: crm`, `lead_event_source: Topsqill`). Once per lead per stage, within Meta's 28 days, sent by the 15-minute worker, dropped after 7 days, 5 tries. Admin → Ads: CRM dataset id, test event code, optional `meta-capi-token`, and sent/failed counts. One-time admin step in Events Manager (connect CRM dataset, share with the ad account, choose stages). REQUIRES_META_API_VALIDATION: whether the system user token can post to the CRM dataset (else set `meta-capi-token`); the API value for the "Conversion Leads" optimisation goal isn't documented, so ad sets keep today's goal until verified.
- Next: browser Pixel with consent + server Lead/ViewContent events (dedup by `event_id`), site-visitor retargeting audiences, deal value on booked leads for revenue/ROAS.
- Meta Pixel + Conversions API (datasets), standard/custom events, dedup; CRM stage changes sent back as conversion leads; revenue/ROAS.
- Meta split tests (ad studies); catalogue + dynamic product ads for e-commerce members.

**Phase 5 — Agents with guardrails (pending §4 of the prompt)**
- Guardrail policies + `agent_actions` execution log (proposed → approved → executed → verified → rolled back).
- Orchestrator that runs specialised agents on the daily data: budget/bid, creative fatigue, audience, lead quality, anomaly detection; each produces recommendations in the existing `campaign_recommendations` shape and, where allowed, executes through the same launch/sync code path.
- Give the marketing assistant write tools that only create pending actions.

**Phase 6 — Scale & governance**
- Brand safety (inventory filters, block lists), account health and ad review status, audit trail of every member/agent change, RLS or workspace scoping checks.

## 3. Estimated order of value

Phase 0 → 1 → 3 → 4 → 5 → 6 (Phase 2 dropped).
