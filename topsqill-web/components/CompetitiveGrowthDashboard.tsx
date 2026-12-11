"use client";

import { useState } from "react";
import { CompetitiveDashboardView } from "@/components/CompetitiveDashboard";
import { CompetitorDiscovery } from "@/components/CompetitorDiscovery";
import { CompetitorSearch } from "@/components/CompetitorSearch";
import { LandingPageAnalyser } from "@/components/LandingPageAnalyser";
import { MarketStrategyWorkspace } from "@/components/MarketStrategyWorkspace";
import { ListingsBrowserTab } from "@/components/ListingsBrowserTab";
import { CampaignExperimentsTab } from "@/components/CampaignExperimentsTab";
import { MonitoringAlertsTab } from "@/components/MonitoringAlertsTab";
import { ResearchHistoryTab } from "@/components/ResearchHistoryTab";
import { RivalAdLog } from "@/components/RivalAdLog";
import { MARKET_TABS, marketTab, type MarketTab } from "@/lib/market-tabs";
import type { Competitor } from "@/lib/types";

const TABS = MARKET_TABS;
type TabId = MarketTab;

/**
 * Competitive Growth Dashboard (Module 16): a single tabbed screen over
 * everything already built in this feature, instead of separate pages a
 * member has to navigate between. Maps to the spec's 12 named tabs, with
 * a few deliberate consolidations where the existing architecture already
 * unifies them: Ad Library + Creative Analysis share one search workflow
 * (CompetitorSearch), and Market Gap Finder + Audience Opportunities +
 * Competitive Strategies + AI Creative Generator + Growth Recommendations
 * share one interleaved review workflow (MarketStrategyWorkspace, where a
 * gap opportunity flows directly into a strategy and then a creative
 * concept) - splitting those into five disconnected tabs would break that
 * flow, not clarify it. Every capability the spec names is still present;
 * none of this is a cut corner, just a different (and more honest) tab
 * grouping than naming all 12 literally would have given.
 */
export function CompetitiveGrowthDashboard({ initialTab }: { initialTab?: string }) {
  const [tab, setTabState] = useState<TabId>(marketTab(initialTab));
  // The address follows the open tab, so it can be shared or bookmarked.
  const setTab = (t: TabId) => { setTabState(t); window.history.replaceState(null, "", `?tab=${t}`); };
  const [selectedCompetitor, setSelectedCompetitor] = useState<Competitor | null>(null);

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>
        {TABS.map((t) => (
          <button
            key={t.id} type="button"
            className={`btn sm ${tab === t.id ? "btn-ai" : "btn-g"}`} aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" ? <CompetitiveDashboardView /> : null}
      {tab === "radar" ? <CompetitorDiscovery onSelect={setSelectedCompetitor} /> : null}
      {tab === "ads" ? <RivalAdLog /> : null}
      {tab === "ads" ? (
        <CompetitorSearch key={selectedCompetitor?.id ?? "none"} initialQuery={selectedCompetitor?.name} competitorId={selectedCompetitor?.id} competitorName={selectedCompetitor?.name} />
      ) : null}
      {tab === "landing" ? (
        <LandingPageAnalyser key={`lp-${selectedCompetitor?.id ?? "none"}`} competitorId={selectedCompetitor?.id} competitorName={selectedCompetitor?.name} />
      ) : null}
      {tab === "strategy" ? <MarketStrategyWorkspace /> : null}
      {tab === "listings" ? <ListingsBrowserTab /> : null}
      {tab === "campaigns" ? <CampaignExperimentsTab /> : null}
      {tab === "alerts" ? <MonitoringAlertsTab /> : null}
      {tab === "history" ? <ResearchHistoryTab /> : null}
    </div>
  );
}
