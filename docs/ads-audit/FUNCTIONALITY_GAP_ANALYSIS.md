# Functionality Gap Analysis

Compares the master prompt (sections 1–3 received; section 4 onwards was cut off) with what exists. Details per feature are in `EXISTING_FUNCTIONALITY_AUDIT.md` and `META_API_AUDIT.md`.

## 1. Where the prompt and the current product disagree (decide before building)

**Decided 2026-12-05:** ads run on Topsqill's account only (managed model kept). The prompt's "customers connect their own accounts / agencies / workspaces" parts are out of scope.

| Topic | Prompt | Today | Why it matters |
|---|---|---|---|
| Whose ad account | Customers connect their own Meta Business portfolios and ad accounts; agencies manage many | Topsqill runs every member's ads on Topsqill's own ad account, paid from a Topsqill wallet | Changes billing (Meta bills the customer vs. Topsqill), permissions (customer OAuth with `ads_management` + Meta App Review Advanced Access), liability for ad policy, and who owns the pixel/audiences. Can support both: keep managed ads for small sellers, add "connect your own account" for larger ones and agencies. |
| Product surface | Full Ads Manager parity (campaign / ad set / ad editing, every setting) | A guided studio: one listing → one campaign → one ad set → one ad, sensible defaults | Ads Manager parity is a large, expert-facing UI. Most Topsqill sellers (a bakery, a dealer) need the guided studio. Recommend: keep the studio as default, add an "Advanced" mode progressively. |
| Autonomy | Agents optimise autonomously within limits | Approve-first everywhere; one opt-in autonomous action (budget shift) | Fits the prompt's "within predefined restrictions" — needs guardrails as data and an execution log before widening autonomy. |
| Tenancy | Workspaces, agencies, multiple portfolios | Member + business | Needs workspace/membership tables; every new table should carry workspace_id. |

## 2. Gaps by area (prompt §3)

| Area | Have | Gap size |
|---|---|---|
| 3.1 Campaign | Leads objective, schedule end date, pause/resume/end, budget | Medium: other 5 objectives, campaign budget (Advantage+), lifetime budget, spend cap, duplication |
| 3.2 Ad set — conversion/bidding | LEAD_GENERATION, lowest cost | Medium: QUALITY_LEAD, cost cap, bid cap, min ROAS, dataset/pixel |
| 3.2 Ad set — audience | Radius/city, extra and excluded areas, Advantage+ audience | Large: age/gender/language, interests/behaviours, custom/lookalike/retargeting audiences |
| 3.2 Ad set — placements | FB + IG automatic | Small-medium: manual placement choice (note: IG Explore removed in v26) |
| 3.3 Ad | One ad, our Page/IG identity, tracked link | Medium: multiple ads, URL parameters UI, existing post, partnership ads |
| 3.4 Creative | Image, video, carousel; AI copy; previews | Medium: multiple text variants (flexible ads), collection, placement-specific assets |
| 3.5/3.6 Advantage+ & creative enhancements | Advantage+ audience on | Medium: `creative_features_spec` opt-ins (names confirmed in docs; write path needs a test call). Do **not** build on Advantage+ shopping/app campaigns — deprecated for create since v25. |
| 3.7 Catalogue | — | Large; only valuable for e-commerce members |
| 3.8 Lead ads | Form, webhook, CRM, scoring | Small: Higher-intent form, conditional questions, conversion leads feedback to Meta (CAPI for CRM) |
| 3.9 Messaging ads | WhatsApp messaging (separate) | Medium: Click-to-WhatsApp ads — high value for Indian SMBs |
| 3.10 App promotion | — | Not relevant to current members |
| 3.11 Bidding & delivery | Daily budget, reallocator | Medium |
| 3.12 Measurement | Lead counts, CPL, CPQL, forecast accuracy | Large: Pixel, CAPI, custom conversions, daily insights, breakdowns, revenue/ROAS |
| 3.13 Experiments | Draft experiments | Medium: Meta ad studies |
| 3.14 Brand safety & account | Admin connection check | Medium: review status per ad, account health, block lists |
| Reliability | Resumable launch | Medium: rate-limit handling, retries with backoff, alerting on failed syncs |

## 3. Things that must not break (current behaviour to protect)

1. Wallet ledger: holds, charges, refunds and idempotent Razorpay handling (`src/ads/ledger.ts`, `ads.service.ts`).
2. Admin approval before any spend.
3. "Created paused, switched on only when complete" launch order (`meta.ts metaLaunch`).
4. Lead routing to the campaign's business board and campaign attribution.
5. Real estate as one business sector (no separate system) — new ad features apply to every business.
6. Facts-only AI copy and refuse-rather-than-guess behaviour.
7. Existing campaigns/drafts keep working — new columns must be optional with safe defaults; no table renames.
