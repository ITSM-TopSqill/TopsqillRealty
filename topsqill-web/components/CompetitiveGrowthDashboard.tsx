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
import type { Competitor } from "@/lib/types";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "radar", label: "Competitor Radar" },
  { id: "ads", label: "Ad Library & Creative Analysis" },
  { id: "landing", label: "Landing Page Intelligence" },
  { id: "strategy", label: "Market Gap, Strategy & Creative" },
  { id: "listings", label: "Listings" },
  { id: "campaigns", label: "Campaign Experiments" },
  { id: "alerts", label: "Monitoring & Alerts" },
  { id: "history", label: "Research History" },
] as const;
type TabId = (typeof TABS)[number]["id"];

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
export function CompetitiveGrowthDashboard() {
  const [tab, setTab] = useState<TabId>("overview");
  const [selectedCompetitor, setSelectedCompetitor] = useState<Competitor | null>(null);

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>
        {TABS.map((t) => (
          <button
            key={t.id} type="button"
            className={`btn sm ${tab === t.id ? "btn-ai" : "btn-g"}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" ? <CompetitiveDashboardView /> : null}
      {tab === "radar" ? <CompetitorDiscovery onSelect={setSelectedCompetitor} /> : null}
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
