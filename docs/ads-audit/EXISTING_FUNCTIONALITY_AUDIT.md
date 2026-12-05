# Existing Functionality Audit — Advertising

Status codes: IMPLEMENTED_AND_WORKING · IMPLEMENTED_BUT_INCOMPLETE · UI_ONLY · BACKEND_ONLY · MOCK_OR_PLACEHOLDER · BROKEN · MISSING · REQUIRES_META_API_VALIDATION.

"Tested" means: **Unit** (backend vitest, 507 tests passing, all external systems faked), **Live** (exercised on topsqill-realty.vercel.app during recent work), or **None**. No campaign has ever been launched to Meta or Google yet: ads are switched off and Topsqill's ad credentials aren't configured, so anything touching Meta is at best REQUIRES_META_API_VALIDATION until a first real launch.

| Feature | Frontend | Backend | Database | Meta API | Tested | Status | Missing | Recommended action |
|---|---|---|---|---|---|---|---|---|
| Campaign studio — property listing | `/campaigns/new` (CampaignForm, AudienceSuggest, PlacesPicker) | `CampaignsService.create`, `planner.ts`, `suggestAudience` | campaigns | — | Unit | IMPLEMENTED_AND_WORKING | — | Keep |
| Campaign studio — business listing | `/campaigns/new?business=` (BusinessCampaignForm) | `createFromBusinessListing` | campaigns.business_listing_id | — | Unit + Live (draft built) | IMPLEMENTED_AND_WORKING | — | Keep |
| Campaign from photo/video | CreativeCampaignForm | `createFromCreative` | campaigns.media_ids/city/link | — | Unit | IMPLEMENTED_AND_WORKING | — | Keep |
| Campaign from approved creative concept | CI pages | `createFromConcept`, CI `create-campaign` | campaigns.source_concept_* | — | Unit | IMPLEMENTED_AND_WORKING | — | Keep |
| Draft marketing plans | Campaigns tab → Draft a plan | `GenericCampaignsService` | generic_campaigns | — | Unit | IMPLEMENTED_BUT_INCOMPLETE | Can't launch | Merge into campaigns as a "plan" step, or retire |
| Campaign detail, forecast, ad studio preview & edit | `/campaigns/[id]`, AdStudio | `detail`, `updateCreatives` | campaigns.creatives/forecast | — | Live | IMPLEMENTED_AND_WORKING | Multiple headline variants not sent to Meta | Send variants once flexible ads are built |
| Podcast ad | CampaignPodcast | `podcast()` | creatives.podcast | — | Live (script) | IMPLEMENTED_BUT_INCOMPLETE | TTS not configured → no MP3 | Configure Google TTS or keep script-only |
| Per-business Campaigns tab | `/my-business/[id]?tab=campaigns` | `list(business)`, business summary | campaigns.business_id | — | Live | IMPLEMENTED_AND_WORKING | — | Keep |
| Wallet top-up & invoices | `/wallet` | ads.service wallet/startTopup/confirm/webhook/invoice, ledger | wallets, wallet_txns, payments | — (Razorpay) | Unit | REQUIRES_META_API_VALIDATION (Razorpay not configured) | Razorpay keys | Configure in test mode |
| Submit for review / admin approval | RunAds; `/admin/campaigns` | submit, withdraw, decide, adminQueue | campaigns status/hold | — | Unit | IMPLEMENTED_AND_WORKING | — | Keep |
| Launch to Meta (lead ads) | — | `launchCampaign` → `metaLaunch` | campaign_deliveries | lead form, campaign, ad set, creative, ad | Unit (faked) | REQUIRES_META_API_VALIDATION | Credentials; bug B1 (housing + exclusions) | Fix B1, then first real launch |
| Launch to Google Search | — | `googleLaunch` | campaign_deliveries | — | Unit | REQUIRES_META_API_VALIDATION (Google) | Credentials | Later |
| Pause / resume / end | RunAds buttons | pause/resume/end → setLive/endCampaign | | status | Unit | REQUIRES_META_API_VALIDATION | — | — |
| Stats sync every 15 min + wallet charging | — | worker campaign-sync → syncCampaign | deliveries.stats, wallet_txns | insights (all-time) | Unit | REQUIRES_META_API_VALIDATION | Daily history, breakdowns | Add daily insights table |
| Auto budget shift Meta↔Google | RunAds toggle | maybeOptimizeBudget | campaigns.auto_optimize/optimize_note | ad set daily_budget | Unit | REQUIRES_META_API_VALIDATION | Needs both platforms live | — |
| Meta leads → CRM | Leads tab | metaLeadWebhook → LeadsService.capture | leads.campaign_id/business_id | leadgen webhook + lead read | Unit | REQUIRES_META_API_VALIDATION | Webhook subscription in Meta app | Configure (guide given) |
| Site enquiry credited to ad (`?ad=`) | SendEnquiry | enquire(campaignId) | leads.campaign_id | — | Unit | IMPLEMENTED_AND_WORKING | Property listings' contact form doesn't pass `?ad=` yet | Extend to property contact |
| Recommendations (alerts/suggestions) | `/campaigns/insights`, campaign page | insights.ts, resolveRecommendation | campaign_recommendations | — | Unit | IMPLEMENTED_AND_WORKING | Only fire with live data | Keep |
| Campaign evolution | `/campaigns/[id]/evolve` | evolution.service | campaign_evolutions | — | Unit | IMPLEMENTED_AND_WORKING | — | Keep |
| Marketing assistant chat | campaigns pages | marketing-assistant.service (read-only tools) | ai_usage | — | Unit | IMPLEMENTED_AND_WORKING | No write tools | Add write tools only behind approval |
| Command centre | `/command-centre` | command-centre.service | — | — | Unit | IMPLEMENTED_AND_WORKING | — | Keep |
| Competitive intelligence (12 modules) + autonomous growth | `/competitive-intelligence`, `/competitive-dashboard`, `/market-strategy` | competitive-intelligence/* | 12 CI tables | Ad Library (EU/UK/political only) | Unit | IMPLEMENTED_AND_WORKING / IMPLEMENTED_BUT_INCOMPLETE (Ad Library scope) | Three overlapping URLs | Consolidate navigation |
| Connector capability registry | `/admin/connectors` | ProviderRegistryService | — | — | Unit | IMPLEMENTED_AND_WORKING | — | Extend to per-member accounts |
| Admin → Ads settings & connection check | `/admin/ads` | adminSettings/saveSettings/check | app_settings | `/me`, ad account, Page | Live (page) | IMPLEMENTED_AND_WORKING | Values not entered yet | Configure |
| Member FB/IG connect | listing/business media pickers | facebook/instagram services | facebook_accounts, instagram_accounts | Graph v23 | Live (button) | IMPLEMENTED_AND_WORKING | Media import only | — |
| Customers connecting their own ad accounts | — | — | `ad_accounts` (unused) | — | None | MISSING | OAuth with ads scopes, App Review, token storage | See roadmap decision §1 |
| Workspaces / agencies / multi-portfolio | — | — | — | — | None | MISSING | | See roadmap |
| Ad sets / ads as editable entities | — | — | jsonb ids only | | None | MISSING | | Phase 3 |
| Audiences (custom, lookalike, saved) | — | customer_segments local only | customer_segments | — | None | MISSING | | Phase 3 |
| Pixel / CAPI / custom conversions | — | — | — | — | None | MISSING | | Phase 4 |
| Catalogue / DPA | — | — | — | — | None | MISSING | | Only for e-commerce members |
| Click-to-WhatsApp / Messenger ads | — | WhatsApp Cloud API messaging exists separately | whatsapp_* | — | None | MISSING | | Phase 3 (strong fit for India) |
| Meta split tests | Draft "experiments" tab | — | — | — | None | UI_ONLY (drafts) | | Phase 4 |
| Brand safety / block lists | — | — | — | — | None | MISSING | | Later |
