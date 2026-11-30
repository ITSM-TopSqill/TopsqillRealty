"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import { PerformanceLearningCard } from "@/components/CompetitiveDashboard";
import type { Competitor, CompetitorAuditTrail, PerformanceLearningSummary } from "@/lib/types";

const KIND_LABEL: Record<string, string> = {
  creative_analysis: "Ad creative analysis", landing_page: "Landing page analysis",
  market_gap: "Market-gap analysis", strategy: "Strategy generation", audience_strategy: "Audience strategy",
  creative_intelligence: "Creative intelligence",
};
const EVIDENCE_SOURCE_LABEL: Record<string, string> = {
  publicly_observed: "Publicly observed", user_provided: "Entered by hand", ai_inference: "AI reasoning - not a verified fact",
  licensed_third_party: "Licensed third-party", first_party_observed: "Your own real data", platform_reported: "Platform-reported",
};

/**
 * Research History (Module 16, spec tab 12): everything this feature has
 * ever said about a competitor, time-ordered and labelled by evidence
 * source - plus the account-wide evidence/performance-learning summary.
 * Nothing recalculated here; both views read straight from Module 15's
 * audit endpoint and Module 11's performance-learning endpoint.
 */
export function ResearchHistoryTab() {
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [competitorId, setCompetitorId] = useState("");
  const [trail, setTrail] = useState<CompetitorAuditTrail | null>(null);
  const [learning, setLearning] = useState<PerformanceLearningSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    clientApi<{ items: Competitor[] }>("/v1/competitive-intelligence/competitors").then((r) => {
      setCompetitors(r.items);
      if (r.items[0]) setCompetitorId(r.items[0].id);
    }).catch(() => {});
    clientApi<PerformanceLearningSummary>("/v1/competitive-intelligence/performance-learning").then(setLearning).catch(() => {});
  }, []);

  useEffect(() => {
    if (!competitorId) return;
    clientApi<CompetitorAuditTrail>(`/v1/competitive-intelligence/competitors/${competitorId}/audit`)
      .then(setTrail).catch((e) => setError((e as Error).message || "Something went wrong."));
  }, [competitorId]);

  return (
    <div className="col" style={{ gap: 16 }}>
      {learning ? <PerformanceLearningCard data={learning} /> : null}

      <div className="card pad">
        <b>Research trail by competitor</b>
        {competitors.length ? (
          <div className="field" style={{ marginTop: 8 }}>
            <label htmlFor="research-competitor">Competitor</label>
            <select id="research-competitor" value={competitorId} onChange={(e) => setCompetitorId(e.target.value)}>
              {competitors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        ) : <p className="small muted" style={{ marginTop: 8 }}>Add a competitor on the Competitor Radar tab first.</p>}
        {error ? <p className="error small" style={{ marginTop: 8 }}>{error}</p> : null}

        {trail?.entries.length ? (
          <div className="col" style={{ gap: 8, marginTop: 12 }}>
            {trail.entries.map((e) => (
              <div key={e.id} className="card pad" style={{ background: "color-mix(in srgb,#8D8AA3 6%,transparent)" }}>
                <div className="spread" style={{ gap: 6, flexWrap: "wrap" }}>
                  <b className="small">{KIND_LABEL[e.kind] ?? e.kind}</b>
                  <span className="pill small">{EVIDENCE_SOURCE_LABEL[e.evidenceSource] ?? e.evidenceSource}</span>
                </div>
                <p className="small muted" style={{ marginTop: 4 }}>{new Date(e.createdAt).toLocaleString("en-IN")} · {e.ageDays}d ago{e.stale ? " · stale, worth a fresh look" : ""}</p>
                <p className="small" style={{ marginTop: 2 }}>{e.summary}</p>
              </div>
            ))}
          </div>
        ) : trail ? <p className="small muted" style={{ marginTop: 12 }}>Nothing recorded yet for this competitor.</p> : null}
      </div>
    </div>
  );
}
