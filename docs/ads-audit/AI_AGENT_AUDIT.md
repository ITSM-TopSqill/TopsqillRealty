# AI & Agent Audit

All AI goes through one gateway: `topsqill-backend/src/ai/claude.service.ts` (Anthropic SDK; admin-selectable model from Opus 5.5 / Sonnet 5.5 / Haiku 5.5 / Fable 5.2; per-feature on/off; quotas; usage logged to `ai_usage`; automatic model fallback). A platform-wide rule runs through every module: **never invent numbers or facts; refuse rather than guess**.

## Inventory

| # | Agent / module | File | What it really does | Writes to Meta? | Status |
|---|---|---|---|---|---|
| 1 | Campaign planner | `campaigns/planner.ts` | Deterministic plan for a property: personas, pincodes, channel split, keywords, qualification, forecast | No | IMPLEMENTED_AND_WORKING |
| 2 | Creative writer (property) | `campaigns.service.ts creatives()` | Claude writes headlines, texts, Hinglish, carousel, reel, Google ad, WhatsApp template; rules fallback | No (used at launch) | IMPLEMENTED_AND_WORKING |
| 3 | Creative writer (business listing) | `business-creatives.ts`, `createFromBusinessListing()` | Facts-only copy, industry CTA, held to Meta/Google limits; sector forecast | No | IMPLEMENTED_AND_WORKING |
| 4 | Podcast ad | `campaigns.service.ts podcast()` | Two-host script (Claude) + TTS MP3 | No | IMPLEMENTED_BUT_INCOMPLETE (TTS not configured on the server → script only) |
| 5 | Performance insights | `campaigns/insights.ts` | Rule-based alerts/suggestions with evidence, confidence, risk, approval; remaining-budget forecast; forecast accuracy | No | IMPLEMENTED_AND_WORKING (rules, not LLM) |
| 6 | Budget reallocator | `ads/runner.ts maybeOptimizeBudget()` | Opt-in, ≤ once/20h, shifts daily budget Meta↔Google toward lower cost per qualified lead | **Yes** (ad set daily budget) | IMPLEMENTED_AND_WORKING — the only autonomous write |
| 7 | Campaign evolution | `campaigns/evolution.service.ts` | Claude proposes redesign changes from real config/performance; approval creates a new draft | No (new draft) | IMPLEMENTED_AND_WORKING |
| 8 | Marketing assistant (chat) | `campaigns/marketing-assistant.service.ts` | Claude tool-use loop with 12 **read-only** tools (campaigns, portfolio, recommendations, leads, forecasts, businesses, capabilities, segments, competitor ads) | No | IMPLEMENTED_AND_WORKING |
| 9 | Platform assistant | `ai/assistant.service.ts` | General site assistant with tools | No | IMPLEMENTED_AND_WORKING |
| 10 | Competitive intelligence chain | `competitive-intelligence/*` | Competitor discovery → creative & landing-page analysis → market gaps → strategy → creative concepts → audience strategy → creative intelligence; concept → draft campaign | No | IMPLEMENTED_AND_WORKING (Ad Library limited to EU/UK/political) |
| 11 | Autonomous growth strategist | `competitive-intelligence/autonomous-growth.service.ts` | Opt-in per business; periodically runs gap → strategy → audience and **queues** results for approval | No | IMPLEMENTED_AND_WORKING ("research_only" / "recommendations" modes; no execute mode) |
| 12 | Command centre | `command-centre/command-centre.service.ts` | Aggregates real numbers from all of the above | No | IMPLEMENTED_AND_WORKING |
| 13 | Customer intelligence | `customer-intelligence/*` | First-party CRM segments | No (not synced as custom audiences) | IMPLEMENTED_BUT_INCOMPLETE |
| 14 | Lead scoring / stale-lead nudges | `leads/scoring.ts`, `worker/stale-leads.ts` | Rule score; AI-drafted follow-ups hourly | No | IMPLEMENTED_AND_WORKING |

## What already matches the prompt

- **Approval before action** is the default everywhere; recommendations carry observation, evidence, diagnosis, action, impact, confidence, risk and approval fields (`campaign_recommendations`).
- **Capability awareness**: `ProviderRegistryService` tells the assistant which platforms are actually connected before it discusses them.
- **One bounded autonomous action** (budget shift) with a cooldown and a written explanation.

## Gaps against an "orchestrator + specialised agents + autonomous execution" design

| Gap | Status |
|---|---|
| A Master Orchestrator that routes work between agents | MISSING (each module is triggered by the user or its own schedule) |
| Agents that can **execute** approved changes on Meta (budget, bid, pause ad, swap creative, audiences) | MISSING except budget shift |
| Guardrails as data (max budget change %, spend ceilings, allowed actions, quiet hours) per business | MISSING (hard-coded in the reallocator) |
| Execution log with before/after and rollback | MISSING (`optimize_note` only) |
| Daily performance history for agents to reason over | MISSING (all-time snapshot only) |
| Learning memory across campaigns (what worked per industry/city) | Partial (`performance-learning.service.ts` labels evidence; forecast accuracy) |
| Write-capable tools for the assistant | MISSING by design (read-only today) |

The section of the master prompt that specifies the agents (§4 onwards) was cut off at "Required" in the message received, so this audit cannot map agent-by-agent yet.
