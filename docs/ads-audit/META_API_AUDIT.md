# Meta API Audit

Code: `topsqill-backend/src/ads/meta.ts` (Marketing API client), `src/ads/runner.ts` (launch/sync), `src/ads/ads.service.ts` (lead webhook), `src/competitive-intelligence/ad-library.ts` (Ad Library), `src/integrations/facebook.service.ts` / `instagram.service.ts` (member media import).

Checked against developers.facebook.com on 2026-12-05 (Graph API versions changelog, Marketing API v25.0/v26.0 changelogs, Campaign, Ad Set, Ad Creative, Creative Features Spec, Special Ad Category, Lead Ads guide). Items Meta's pages did not answer are marked REQUIRES_META_API_VALIDATION.

## 1. Version and authentication

| Item | Current | Status | Note |
|---|---|---|---|
| Marketing API version | Admin setting, default `v25.0` (`src/ads/settings.ts`) | IMPLEMENTED_AND_WORKING | v25.0 is still supported (Marketing changelog: available until Feb 23 2027; the versions table says TBD). **Latest is v26.0** (July 29 2026). Plan the move before Feb 2027. |
| Member FB/IG connect | `facebook.service.ts` uses v23.0 hard-coded | IMPLEMENTED_BUT_INCOMPLETE | Graph v23.0 is supported to Oct 2027; should read the same setting. |
| Auth for ads | One **system-user token** for Topsqill's own Business portfolio (`ADS_META_ADS_TOKEN`) | IMPLEMENTED_AND_WORKING (not yet configured) | Never expires; no refresh needed. |
| Customer OAuth for their own ad accounts | None. FB Login scopes are `pages_show_list,pages_read_engagement` (media import only) | MISSING | Needs `ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_manage_ads` + Meta App Review (Advanced Access) + long-lived token storage/re-auth. |
| Token expiry / re-auth handling | n/a for system user | MISSING (for customer tokens) | |
| Rate limits (`X-Business-Use-Case-Usage`, error codes 17/80004/613) | Not read; no backoff | MISSING | Sync runs every 15 min per campaign — fine at today's volume, will throttle at scale. |
| Retries / transient errors | None in `graph()` | MISSING | Launch is resumable per step (ids saved), but a transient error fails the delivery. |
| Error messages | `error_user_msg` → `MetaError` (shown to admin/member) | IMPLEMENTED_AND_WORKING | |

## 2. Objects the integration creates (validated)

| Call | Fields sent | Docs check |
|---|---|---|
| `POST /{page}/leadgen_forms` | name, locale, questions (FULL_NAME, PHONE, EMAIL, one CUSTOM timeline), privacy_policy, follow_up_action_url, thank_you_page | Valid. Uses "More volume" default; **Higher intent / review step not set**. |
| `POST /act_/campaigns` | objective `OUTCOME_LEADS`, status PAUSED, buying_type AUCTION, `special_ad_categories` [] or [HOUSING], `special_ad_category_country` [IN], `is_adset_budget_sharing_enabled: false` | Valid. `special_ad_categories` is required on every create — we always send it. |
| `POST /act_/adsets` | daily_budget (≥₹100), billing_event IMPRESSIONS, optimization_goal LEAD_GENERATION, bid_strategy LOWEST_COST_WITHOUT_CAP, destination_type ON_AD, promoted_object {page_id}, start/end, targeting (geo custom_locations or cities, excluded_geo_locations, age_min 25 unless housing, publisher_platforms facebook+instagram, `targeting_automation.advantage_audience: 1`) | Valid. Sending `advantage_audience` explicitly already satisfies the v26.0 rule. `QUALITY_LEAD` optimisation is available and not used. |
| `POST /act_/advideos` | file_url | Valid. |
| `POST /act_/adcreatives` | object_story_spec {page_id, instagram_user_id, link_data / video_data / carousel child_attachments, call_to_action with lead_gen_form_id} | Valid; `instagram_user_id` is the current field. No `degrees_of_freedom_spec` (Advantage+ creative) sent. |
| `POST /act_/ads` then status ACTIVE on ad, ad set, campaign | | Valid. |
| `POST /{adset}` daily_budget | budget reallocator | Valid. |
| `POST /{campaign}` status | pause/resume/end | Valid. |
| `GET /{campaign}/insights` | spend, impressions, clicks, actions, date_preset=maximum | Valid; all-time only, no breakdowns, no daily series. |
| `GET /{leadgen_id}` | field_data, form_id, campaign_id, ad_id | Valid. |
| `POST /{page}/subscribed_apps` leadgen | | Valid. |
| `GET /ads_archive` (Ad Library) | | Works only for EU/UK and political ads — India commercial ads are out of Meta's scope (documented in `ad-library.ts`). |

## 3. Bugs found

| # | Issue | Where | Severity |
|---|---|---|---|
| B1 | **When Housing category is on, "Don't show ads in these areas" sends `excluded_geo_locations`, which Meta rejects for special ad categories ("Location exclusion is not supported", hard error).** | `meta.ts` ad set targeting | High — launch fails for that campaign. Fix: drop exclusions (and tell the member) when housing is on. |
| B2 | Housing requires age 18–65+ and no gender; code omits age_min when housing — correct. Radius ≥ 25 km enforced (docs: 15 mi/25 km US/CA, 15 km EU) — correct. | | OK |
| B3 | Special ad categories for India: Meta's docs say non-US/CA/EU advertisers must send the field but may opt in or out of restrictions; the code's admin toggle matches this. | | OK — REQUIRES_META_API_VALIDATION on first real launch. |
| B4 | Google Ads client uses an admin-set API version; not checked in this audit. | `google.ts` | REQUIRES_META_API_VALIDATION (Google, not Meta). |

## 4. Capability coverage vs. the master prompt (§3)

Legend: W = API writable, R = read-only, X = not in public API, ✓ built, ✗ not built.

| Area | Meta API | Built | Status |
|---|---|---|---|
| Objectives | W (6 OUTCOME_*) | Leads only | IMPLEMENTED_BUT_INCOMPLETE |
| Special ad categories | W | HOUSING toggle | IMPLEMENTED_BUT_INCOMPLETE (no EMPLOYMENT/FINANCIAL) |
| Campaign budget (Advantage+ campaign budget), lifetime budget, spend cap | W | Ad-set daily budget only | MISSING |
| Scheduling | W | Start now, end date | IMPLEMENTED_BUT_INCOMPLETE |
| Duplicate / edit live campaign | W | Pause/resume/end; budget shift; edit = new draft | IMPLEMENTED_BUT_INCOMPLETE |
| Bid strategies (cost cap, bid cap, min ROAS) | W | Lowest cost only | MISSING |
| Geo targeting (radius, cities, exclusions) | W | ✓ | IMPLEMENTED_AND_WORKING (see B1) |
| Age/gender/language/interests/behaviours | W (restricted under SAC) | Age min only | MISSING |
| Custom / lookalike audiences | W | ✗ | MISSING |
| Advantage+ audience | W | ✓ always on | IMPLEMENTED_AND_WORKING (not a member choice) |
| Placements | W (Explore removed in v26) | FB + IG, automatic within them | IMPLEMENTED_BUT_INCOMPLETE |
| Creatives: single image, video, carousel | W | ✓ | IMPLEMENTED_AND_WORKING |
| Collection, flexible ads, multiple text variants | W | One headline/text sent | MISSING |
| Advantage+ creative features (`creative_features_spec`: standard_enhancements, image_touchups, image_animation, music_generation, text_optimizations, text_translation, translate_voiceover, video_highlights, video_to_image, …) | W at creative creation (opt-in per feature) | ✗ | MISSING / REQUIRES_META_API_VALIDATION (docs list the names; the write path for opt-in needs a test call) |
| Lead ads | W | ✓ form + webhook + CRM | IMPLEMENTED_AND_WORKING (no Higher-intent, conditional questions, CRM feedback to Meta) |
| Click-to-WhatsApp / Messenger / IG Direct ads | W | ✗ (WhatsApp Cloud API messaging exists separately) | MISSING |
| App promotion | W | ✗ | MISSING (no app product) |
| Advantage+ shopping/app campaigns | Deprecated for create since v25 (all versions May 19 2026) → new Advantage+ campaign structure | ✗ | Do not build on the old API |
| Catalogue / dynamic product ads | W | ✗ | MISSING |
| Pixel / Conversions API / datasets / custom conversions | W | ✗ | MISSING |
| Insights | R | All-time totals per campaign | IMPLEMENTED_BUT_INCOMPLETE (no breakdowns, no daily series, no ad-set/ad level) |
| Split testing (ad studies) / Conversion Lift | W (eligibility-gated) | ✗ (internal draft "experiments" only) | MISSING |
| Brand safety / inventory filters / block lists | W | ✗ | MISSING |
| Ad review status / account health | R | Account status in admin check only | IMPLEMENTED_BUT_INCOMPLETE |
| Partnership ads | W (permission-gated) | ✗ | MISSING |
| Poll ads | Removed Oct 27 2026 | — | Do not build |
