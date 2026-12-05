# Implementation Roadmap (proposed — nothing built yet)

Principle: extend, don't rebuild. Every phase keeps the guided studio, wallet, approval flow and lead routing working (see the "must not break" list in `FUNCTIONALITY_GAP_ANALYSIS.md` §3).

## 1. Decisions needed first

| # | Decision | Recommendation |
|---|---|---|
| D1 | Managed ads only, bring-your-own Meta account only, or both? | **Both.** Keep managed ads (Topsqill's account + wallet) as the default for small sellers; add "Connect your Meta ad account" for larger businesses and agencies, using the existing unused `ad_accounts` table. |
| D2 | Guided studio vs. Ads Manager parity | Guided studio stays the default; add an **Advanced** panel per campaign that exposes ad set/ad settings progressively. |
| D3 | How much autonomy | Start with approve-every-change; allow auto-execute only for actions a business opts into, with numeric guardrails (e.g. max ±20% budget/day, spend ceiling, pause-only). |
| D4 | Rest of the master prompt | Section 4 (AI agents) onwards was cut off at "Required"; it is needed to finalise phases 5–6. |

## 2. Phases

**Phase 0 — Make what exists real (days, no new product surface)**
- Fix B1: drop location exclusions when the Housing category is on (and tell the member).
- Configure Meta (system user, ad account, Page, leadgen webhook) and Razorpay test mode; run one ₹3–6k test campaign end to end.
- Add retries with backoff and rate-limit header handling to `graph()`; alert admin on repeated sync failures.
- Move member FB/IG connect to the same configurable API version; plan v25 → v26 before Feb 2027.

**Phase 1 — Measurement foundation (needed by every agent)**
- `campaign_insights_daily` table + sync daily rows (spend, impressions, clicks, leads, actions) with breakdowns (age, placement, region).
- Per-ad-set/ad reading once there are several.
- Credit property-listing enquiries from `?ad=` (business listings already do).

**Phase 2 — Connect your own Meta account (D1)**
- Facebook Login for Business with ads scopes; Meta App Review (Advanced Access for `ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_manage_ads`).
- Store tokens encrypted/out of DB, referenced from `ad_accounts.secret_ref`; token health checks and re-auth prompts.
- A campaign chooses: "Run on Topsqill (wallet)" or "Run on my ad account (Meta bills me)". Launch/sync code takes the account context instead of the global one.
- Workspaces + members/roles (agency use), `workspace_id` on businesses.

**Phase 3 — Ads Manager depth, progressively**
- Objectives beyond Leads (Traffic, Sales, Engagement, Awareness), campaign budget / lifetime budget / spend cap, bid strategies (cost cap, bid cap, min ROAS).
- Audience: age/gender/language (respecting special ad category rules), interests via targeting search, custom audiences from `customer_segments`, lookalikes, retargeting.
- Placements: Advantage+ or manual (no IG Explore on v26).
- Creatives: multiple headlines/texts (flexible ads), Advantage+ creative feature opt-ins via `creative_features_spec` (validate write path first), collection.
- Click-to-WhatsApp ads (reusing the WhatsApp integration) — high value in India.
- Editable ad sets/ads tables once more than one exists per campaign.

**Phase 4 — Conversion data**
- Meta Pixel + Conversions API (datasets), standard/custom events, dedup; CRM stage changes sent back as conversion leads; revenue/ROAS.
- Meta split tests (ad studies); catalogue + dynamic product ads for e-commerce members.

**Phase 5 — Agents with guardrails (pending §4 of the prompt)**
- Guardrail policies + `agent_actions` execution log (proposed → approved → executed → verified → rolled back).
- Orchestrator that runs specialised agents on the daily data: budget/bid, creative fatigue, audience, lead quality, anomaly detection; each produces recommendations in the existing `campaign_recommendations` shape and, where allowed, executes through the same launch/sync code path.
- Give the marketing assistant write tools that only create pending actions.

**Phase 6 — Scale & governance**
- Brand safety (inventory filters, block lists), account health and ad review status, audit trail of every member/agent change, RLS or workspace scoping checks.

## 3. Estimated order of value

Phase 0 → 1 → (2 if agencies/large accounts are the target, else 3) → 4 → 5 → 6.
