"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import { AutonomousGrowthPanel } from "@/components/AutonomousGrowthPanel";
import { AutopilotSwitch } from "@/components/AutopilotSwitch";
import { CreativeIntelligencePanel } from "@/components/CreativeIntelligencePanel";
import type { Competitor, MarketGapAnalysis, CompetitiveStrategyBatch, CreativeConceptBatch, AudienceStrategyBatch } from "@/lib/types";

type Business = { id: string; name: string };
type MyListing = { id: string; title: string; status: string };
type BusinessListing = { id: string; name: string; status: string };
const CONFIDENCE_COLOR: Record<string, string> = { high: "#12B76A", medium: "#B9850A", low: "#8D8AA3" };

/**
 * Market Gap Engine (Module 5) + Strategy Generator (Module 6): pick
 * accepted competitors and a business profile, find evidence-grounded
 * opportunities, approve the ones that hold up, then generate 1-3
 * differentiation strategies - optionally building on the approved
 * opportunities. Nothing here launches a campaign; it's analysis the
 * member reviews one decision at a time, same discipline as Campaign
 * Evolution's approve/reject flow.
 */
export function MarketStrategyWorkspace() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessId, setBusinessId] = useState("");
  const [myListings, setMyListings] = useState<MyListing[]>([]);
  const [listingId, setListingId] = useState("");
  const [groundIn, setGroundIn] = useState<"business" | "listing">("business");
  const [businessListings, setBusinessListings] = useState<BusinessListing[]>([]);
  const [businessListingId, setBusinessListingId] = useState("");
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [gapBusy, setGapBusy] = useState(false);
  const [gapError, setGapError] = useState("");
  const [gap, setGap] = useState<MarketGapAnalysis | null>(null);

  const [stratBusy, setStratBusy] = useState(false);
  const [stratError, setStratError] = useState("");
  const [strategyBatch, setStrategyBatch] = useState<CompetitiveStrategyBatch | null>(null);

  const [conceptBatches, setConceptBatches] = useState<Record<string, CreativeConceptBatch>>({});
  const [conceptBusyKey, setConceptBusyKey] = useState<string | null>(null);
  const [conceptError, setConceptError] = useState("");

  const [audienceBusy, setAudienceBusy] = useState(false);
  const [audienceError, setAudienceError] = useState("");
  const [audienceBatch, setAudienceBatch] = useState<AudienceStrategyBatch | null>(null);

  useEffect(() => {
    clientApi<{ items: Business[] }>("/v1/business").then((r) => { setBusinesses(r.items); if (r.items[0]) setBusinessId(r.items[0].id); }).catch(() => {});
    clientApi<{ items: MyListing[] }>("/v1/listings/mine").then((r) => { setMyListings(r.items); if (r.items[0]) setListingId(r.items[0].id); }).catch(() => {});
  }, []);

  // A business is compared with its own competitors; a listing can use any of them.
  const rivalsOf = groundIn === "listing" ? "" : businessId;
  useEffect(() => {
    let current = true;
    setCompetitors([]); setSelected(new Set());
    clientApi<{ items: Competitor[] }>(`/v1/competitive-intelligence/competitors${rivalsOf ? `?businessId=${rivalsOf}` : ""}`)
      .then((r) => { if (current) setCompetitors(r.items.filter((c) => c.status === "accepted")); }).catch(() => {});
    return () => { current = false; };
  }, [rivalsOf]);

  useEffect(() => {
    setBusinessListingId("");
    if (!businessId) { setBusinessListings([]); return; }
    clientApi<{ items: BusinessListing[] }>(`/v1/business/${businessId}/listings`).then((r) => setBusinessListings(r.items)).catch(() => setBusinessListings([]));
  }, [businessId]);

  const groundingId = groundIn === "listing" ? listingId : businessId;
  const groundingBody = groundIn === "listing"
    ? { listingId: listingId || undefined }
    : { businessId: businessId || undefined, businessListingId: businessListingId || undefined };

  function toggle(id: string) {
    setSelected((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else if (next.size < 5) next.add(id); return next; });
  }

  async function findGaps() {
    if (!selected.size) { setGapError("Pick at least one tracked competitor."); return; }
    setGapBusy(true); setGapError(""); setGap(null); setStrategyBatch(null);
    try {
      const row = await clientApi<MarketGapAnalysis>("/v1/competitive-intelligence/market-gaps", {
        method: "POST", body: { ...groundingBody, competitorIds: [...selected] },
      });
      setGap(row);
    } catch (e) { setGapError((e as Error).message || "Something went wrong."); }
    finally { setGapBusy(false); }
  }

  async function resolveOpportunity(oppId: string, status: "approved" | "rejected") {
    if (!gap) return;
    try {
      const row = await clientApi<MarketGapAnalysis>(`/v1/competitive-intelligence/market-gaps/${gap.id}/opportunities/${oppId}/resolve`, { method: "POST", body: { status } });
      setGap(row);
    } catch (e) { setGapError((e as Error).message || "Something went wrong."); }
  }

  async function generateStrategies() {
    if (!selected.size) { setStratError("Pick at least one tracked competitor."); return; }
    setStratBusy(true); setStratError("");
    try {
      const row = await clientApi<CompetitiveStrategyBatch>("/v1/competitive-intelligence/strategies", {
        method: "POST", body: { ...groundingBody, competitorIds: [...selected], marketGapAnalysisId: gap?.id },
      });
      setStrategyBatch(row);
    } catch (e) { setStratError((e as Error).message || "Something went wrong."); }
    finally { setStratBusy(false); }
  }

  async function resolveStrategy(stratId: string, status: "approved" | "rejected") {
    if (!strategyBatch) return;
    try {
      const row = await clientApi<CompetitiveStrategyBatch>(`/v1/competitive-intelligence/strategies/${strategyBatch.id}/items/${stratId}/resolve`, { method: "POST", body: { status } });
      setStrategyBatch(row);
    } catch (e) { setStratError((e as Error).message || "Something went wrong."); }
  }

  const approvedGapCount = gap ? Object.values(gap.decisions).filter((d) => d === "approved").length : 0;

  async function generateConceptsFromGap(oppId: string) {
    if (!gap) return;
    setConceptBusyKey(oppId); setConceptError("");
    try {
      const row = await clientApi<CreativeConceptBatch>("/v1/competitive-intelligence/concepts", {
        method: "POST", body: { marketGapAnalysisId: gap.id, opportunityId: oppId },
      });
      setConceptBatches((m) => ({ ...m, [oppId]: row }));
    } catch (e) { setConceptError((e as Error).message || "Something went wrong."); }
    finally { setConceptBusyKey(null); }
  }

  async function generateConceptsFromStrategy(stratId: string) {
    if (!strategyBatch) return;
    setConceptBusyKey(stratId); setConceptError("");
    try {
      const row = await clientApi<CreativeConceptBatch>("/v1/competitive-intelligence/concepts", {
        method: "POST", body: { competitiveStrategyId: strategyBatch.id, strategyItemId: stratId },
      });
      setConceptBatches((m) => ({ ...m, [stratId]: row }));
    } catch (e) { setConceptError((e as Error).message || "Something went wrong."); }
    finally { setConceptBusyKey(null); }
  }

  async function resolveConcept(key: string, batchId: string, conceptId: string, status: "approved" | "rejected") {
    try {
      const row = await clientApi<CreativeConceptBatch>(`/v1/competitive-intelligence/concepts/${batchId}/items/${conceptId}/resolve`, { method: "POST", body: { status } });
      setConceptBatches((m) => ({ ...m, [key]: row }));
    } catch (e) { setConceptError((e as Error).message || "Something went wrong."); }
  }

  async function findAudienceSegments() {
    if (!businessId) return;
    setAudienceBusy(true); setAudienceError("");
    try {
      const row = await clientApi<AudienceStrategyBatch>("/v1/competitive-intelligence/audience-strategy", {
        method: "POST", body: { businessId, competitorIds: [...selected] },
      });
      setAudienceBatch(row);
    } catch (e) { setAudienceError((e as Error).message || "Something went wrong."); }
    finally { setAudienceBusy(false); }
  }

  async function resolveAudienceSegment(segId: string, status: "approved" | "rejected") {
    if (!audienceBatch) return;
    try {
      const row = await clientApi<AudienceStrategyBatch>(`/v1/competitive-intelligence/audience-strategy/${audienceBatch.id}/segments/${segId}/resolve`, { method: "POST", body: { status } });
      setAudienceBatch(row);
    } catch (e) { setAudienceError((e as Error).message || "Something went wrong."); }
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card pad">
        <b>Gaps &amp; strategy</b>
        <p className="small muted" style={{ marginTop: 2 }}>Compare your business against tracked competitors to find real opportunities, then generate differentiation strategies grounded in the evidence.</p>

        {myListings.length ? (
          <div className="row" style={{ gap: 14, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
            <label className="small" style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="radio" name="ground-in" checked={groundIn === "business"} onChange={() => setGroundIn("business")} /> Business profile
            </label>
            <label className="small" style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="radio" name="ground-in" checked={groundIn === "listing"} onChange={() => setGroundIn("listing")} /> A real estate listing
            </label>
          </div>
        ) : null}

        <div className="row" style={{ gap: 12, marginTop: 10, flexWrap: "wrap" }}>
          {groundIn === "business" ? (
            businesses.length ? (
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="mg-biz">Business profile</label>
                <select id="mg-biz" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
                  {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            ) : <p className="small muted">Add a business profile first, so opportunities are grounded in your real positioning.</p>
          ) : null}
          {groundIn === "business" && businessListings.length ? (
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="mg-biz-listing">Focus on a listing (optional)</label>
              <select id="mg-biz-listing" value={businessListingId} onChange={(e) => setBusinessListingId(e.target.value)}>
                <option value="">Whole business</option>
                {businessListings.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          ) : null}
          {groundIn === "listing" ? (
            myListings.length ? (
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="mg-listing">Listing</label>
                <select id="mg-listing" value={listingId} onChange={(e) => setListingId(e.target.value)}>
                  {myListings.map((l) => <option key={l.id} value={l.id}>{l.title} ({l.status})</option>)}
                </select>
              </div>
            ) : <p className="small muted">You have no listings yet.</p>
          ) : null}
        </div>

        {competitors.length ? (
          <div className="col" style={{ gap: 4, marginTop: 10 }}>
            <span className="small muted">Accepted competitors (pick up to 5)</span>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {competitors.map((c) => (
                <label key={c.id} className="chip" style={{ cursor: "pointer", background: selected.has(c.id) ? "color-mix(in srgb,#6A3FE0 16%,transparent)" : undefined }}>
                  <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} style={{ marginRight: 6 }} />
                  {c.name}
                </label>
              ))}
            </div>
          </div>
        ) : <p className="small muted" style={{ marginTop: 10 }}>No accepted competitors yet - accept at least one on the Competitors tab first.</p>}

        <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ai" disabled={gapBusy || !groundingId} onClick={findGaps}>{gapBusy ? "Finding…" : "🔎 Find market-gap opportunities"}</button>
          <button type="button" className="btn btn-o" disabled={stratBusy || !groundingId} onClick={generateStrategies} title={gap ? "Builds on this analysis's approved opportunities" : "Generate strategies directly from business/listing + competitors"}>
            {stratBusy ? "Generating…" : "🎯 Generate strategies"}
          </button>
          <button type="button" className="btn btn-o" disabled={audienceBusy || !businessId || groundIn === "listing"} onClick={findAudienceSegments} title="Audience hypotheses from your business profile and saved CRM segments - not available yet for a listing">
            {audienceBusy ? "Finding…" : "👥 Find audience segments"}
          </button>
        </div>
        {gapError ? <p className="error small" style={{ marginTop: 8 }}>{gapError}</p> : null}
        {stratError ? <p className="error small" style={{ marginTop: 8 }}>{stratError}</p> : null}
        {audienceError ? <p className="error small" style={{ marginTop: 8 }}>{audienceError}</p> : null}
      </div>

      {businessId ? <AutopilotSwitch key={`ap-${businessId}`} businessId={businessId} /> : null}
      {businessId ? <AutonomousGrowthPanel key={businessId} businessId={businessId} /> : null}
      <CreativeIntelligencePanel selectedCompetitorIds={[...selected]} />

      {gap ? (
        <div className="card pad">
          <div className="spread">
            <b>Opportunities</b>
            <span className="small muted">{approvedGapCount} approved</span>
          </div>
          <div className="col" style={{ gap: 10, marginTop: 8 }}>
            {gap.opportunities.map((o) => {
              const decision = gap.decisions[o.id];
              return (
                <div key={o.id} className="card pad" style={{ borderLeft: "4px solid #6A3FE0" }}>
                  <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
                    <b className="small">{o.opportunity}</b>
                    <span className="pill small" style={{ background: `color-mix(in srgb,${CONFIDENCE_COLOR[o.confidence]} 16%,transparent)`, color: CONFIDENCE_COLOR[o.confidence] }}>{o.confidence} confidence</span>
                  </div>
                  <div className="col" style={{ gap: 4, marginTop: 6 }}>
                    <p className="small"><b>Observation</b> — {o.observation}</p>
                    <p className="small"><b>Evidence</b> — {o.evidence}</p>
                    <p className="small"><b>Why it matters</b> — {o.businessRelevance}</p>
                    <p className="small"><b>Suggested campaign</b> — {o.suggestedCampaign}</p>
                    <p className="small"><b>Suggested creative angle</b> — {o.suggestedCreative}</p>
                    <p className="small"><b>Suggested audience</b> — {o.suggestedAudience}</p>
                    <p className="small muted"><b>Risk</b> — {o.risk}</p>
                    <p className="small muted"><b>How to validate cheaply</b> — {o.validationExperiment}</p>
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 8 }}>
                    <button type="button" className={`btn sm ${decision === "approved" ? "btn-ai" : "btn-g"}`} onClick={() => resolveOpportunity(o.id, "approved")}>{decision === "approved" ? "✓ Approved" : "Approve"}</button>
                    <button type="button" className={`btn sm ${decision === "rejected" ? "btn-ai" : "btn-g"}`} onClick={() => resolveOpportunity(o.id, "rejected")}>{decision === "rejected" ? "✓ Rejected" : "Reject"}</button>
                    {decision === "approved" ? (
                      <button type="button" className="btn btn-o sm" disabled={conceptBusyKey === o.id} onClick={() => generateConceptsFromGap(o.id)}>
                        {conceptBusyKey === o.id ? "Generating…" : "✨ Generate creative concepts"}
                      </button>
                    ) : null}
                  </div>
                  {conceptBatches[o.id] ? <ConceptList batch={conceptBatches[o.id]} businessId={groundIn === "business" ? businessId : ""} listingId={groundIn === "listing" ? listingId : ""} businessListingId={groundIn === "business" ? businessListingId : ""} onResolve={(cid, status) => resolveConcept(o.id, conceptBatches[o.id].id, cid, status)} /> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {strategyBatch ? (
        <div className="card pad">
          <b>Strategies</b>
          <div className="col" style={{ gap: 10, marginTop: 8 }}>
            {strategyBatch.strategies.map((s) => {
              const decision = strategyBatch.decisions[s.id];
              return (
                <div key={s.id} className="card pad" style={{ borderLeft: "4px solid #12B76A" }}>
                  <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
                    <b className="small">{s.label}</b>
                    <span className="pill small" style={{ background: `color-mix(in srgb,${CONFIDENCE_COLOR[s.confidence]} 16%,transparent)`, color: CONFIDENCE_COLOR[s.confidence] }}>{s.confidence} confidence</span>
                  </div>
                  <div className="col" style={{ gap: 4, marginTop: 6 }}>
                    <p className="small"><b>Why this fits</b> — {s.rationale}</p>
                    <p className="small"><b>Positioning</b> — {s.positioning}</p>
                    <p className="small"><b>Target segment</b> — {s.targetSegment}</p>
                    <p className="small"><b>Key message</b> — {s.keyMessage}</p>
                    <p className="small"><b>Differentiation</b> — {s.differentiation}</p>
                    <p className="small muted"><b>Risk</b> — {s.risk}</p>
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 8 }}>
                    <button type="button" className={`btn sm ${decision === "approved" ? "btn-ai" : "btn-g"}`} onClick={() => resolveStrategy(s.id, "approved")}>{decision === "approved" ? "✓ Approved" : "Approve"}</button>
                    <button type="button" className={`btn sm ${decision === "rejected" ? "btn-ai" : "btn-g"}`} onClick={() => resolveStrategy(s.id, "rejected")}>{decision === "rejected" ? "✓ Rejected" : "Reject"}</button>
                    {decision === "approved" ? (
                      <button type="button" className="btn btn-o sm" disabled={conceptBusyKey === s.id} onClick={() => generateConceptsFromStrategy(s.id)}>
                        {conceptBusyKey === s.id ? "Generating…" : "✨ Generate creative concepts"}
                      </button>
                    ) : null}
                  </div>
                  {conceptBatches[s.id] ? <ConceptList batch={conceptBatches[s.id]} businessId={groundIn === "business" ? businessId : ""} listingId={groundIn === "listing" ? listingId : ""} businessListingId={groundIn === "business" ? businessListingId : ""} onResolve={(cid, status) => resolveConcept(s.id, conceptBatches[s.id].id, cid, status)} /> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {conceptError ? <p className="error small">{conceptError}</p> : null}

      {audienceBatch ? (
        <div className="card pad">
          <b>Audience segments</b>
          <p className="small muted" style={{ marginTop: 2 }}>Never a competitor's actual customer list - grounded in your own business profile and saved CRM segments only. No fabricated audience sizes.</p>
          <div className="col" style={{ gap: 10, marginTop: 8 }}>
            {audienceBatch.segments.map((s) => {
              const decision = audienceBatch.decisions[s.id];
              return (
                <div key={s.id} className="card pad" style={{ borderLeft: "4px solid #B9850A" }}>
                  <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
                    <b className="small">{s.name}</b>
                    <span className="pill small" style={{ background: `color-mix(in srgb,${CONFIDENCE_COLOR[s.confidence]} 16%,transparent)`, color: CONFIDENCE_COLOR[s.confidence] }}>{s.confidence} confidence</span>
                  </div>
                  <div className="col" style={{ gap: 4, marginTop: 6 }}>
                    <p className="small"><b>Why valuable</b> — {s.whyValuable}</p>
                    <p className="small"><b>Available signals</b> — {s.availableSignals}</p>
                    <p className="small muted"><b>Data source</b> — {s.dataSource}</p>
                    <p className="small"><b>How to target it</b> — {s.providerCompatibility}</p>
                    <p className="small muted"><b>Audience size</b> — {s.audienceEstimate}</p>
                    <p className="small muted"><b>Restrictions</b> — {s.restrictions}</p>
                    <p className="small"><b>Creative angle</b> — {s.creativeRecommendation}</p>
                    <p className="small muted"><b>How to test cheaply</b> — {s.testPlan}</p>
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 8 }}>
                    <button type="button" className={`btn sm ${decision === "approved" ? "btn-ai" : "btn-g"}`} onClick={() => resolveAudienceSegment(s.id, "approved")}>{decision === "approved" ? "✓ Approved" : "Approve"}</button>
                    <button type="button" className={`btn sm ${decision === "rejected" ? "btn-ai" : "btn-g"}`} onClick={() => resolveAudienceSegment(s.id, "rejected")}>{decision === "rejected" ? "✓ Rejected" : "Reject"}</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ConceptList({ batch, businessId, listingId, businessListingId, onResolve }: { batch: CreativeConceptBatch; businessId: string; listingId?: string; businessListingId?: string; onResolve: (conceptId: string, status: "approved" | "rejected") => void }) {
  return (
    <div className="col" style={{ gap: 8, marginTop: 10 }}>
      {batch.concepts.map((c) => (
        <ConceptCard key={c.id} batchId={batch.id} concept={c} decision={batch.decisions[c.id]} businessId={businessId} listingId={listingId} businessListingId={businessListingId} onResolve={onResolve} />
      ))}
    </div>
  );
}

function ConceptCard({ batchId, concept: c, decision, businessId, listingId, businessListingId, onResolve }: {
  batchId: string; concept: CreativeConceptBatch["concepts"][number]; decision?: "approved" | "rejected"; businessId: string; listingId?: string; businessListingId?: string;
  onResolve: (conceptId: string, status: "approved" | "rejected") => void;
}) {
  const [budgetInr, setBudgetInr] = useState("10000");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ id: string } | null>(null);

  async function createCampaign() {
    const amount = Number(budgetInr);
    if (!amount || amount <= 0) { setError("Enter a real budget."); return; }
    setBusy(true); setError("");
    try {
      const row = listingId
        ? await clientApi<{ id: string }>("/v1/campaigns/from-concept", {
            method: "POST", body: { listingId, creativeConceptBatchId: batchId, conceptId: c.id, budgetInr: amount },
          })
        : await clientApi<{ id: string }>(`/v1/competitive-intelligence/concepts/${batchId}/items/${c.id}/create-campaign`, {
            method: "POST", body: { businessId, businessListingId: businessListingId || undefined, budgetInr: amount },
          });
      setCreated(row);
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  return (
    <div className="card pad" style={{ background: "color-mix(in srgb,#6A3FE0 5%,transparent)" }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
        <b className="small">{c.angle}</b>
        <span className="pill small" style={{ background: `color-mix(in srgb,${CONFIDENCE_COLOR[c.confidence]} 16%,transparent)`, color: CONFIDENCE_COLOR[c.confidence] }}>{c.format}</span>
      </div>
      <div className="col" style={{ gap: 4, marginTop: 6 }}>
        <p className="small"><b>Headlines</b> — {c.headlines.join(" · ")}</p>
        <p className="small"><b>Primary text</b> — {c.primaryTexts.join(" · ")}</p>
        <p className="small"><b>CTA</b> — {c.ctaVariations.join(" · ")}</p>
        <p className="small muted"><b>Visual idea</b> — {c.visualConcept}</p>
        <p className="small muted"><b>Video idea</b> — {c.videoConcept}</p>
        {c.carouselConcept ? <p className="small muted"><b>Carousel idea</b> — {c.carouselConcept}</p> : null}
      </div>
      <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className={`btn sm ${decision === "approved" ? "btn-ai" : "btn-g"}`} onClick={() => onResolve(c.id, "approved")}>{decision === "approved" ? "✓ Approved" : "Approve"}</button>
        <button type="button" className={`btn sm ${decision === "rejected" ? "btn-ai" : "btn-g"}`} onClick={() => onResolve(c.id, "rejected")}>{decision === "rejected" ? "✓ Rejected" : "Reject"}</button>
        {decision === "approved" && !created ? (
          <>
            <input type="number" min={1} value={budgetInr} onChange={(e) => setBudgetInr(e.target.value)} style={{ width: 110 }} aria-label="Budget in rupees" />
            <button type="button" className="btn btn-o sm" disabled={busy} onClick={createCampaign}>
              {busy ? "Creating…" : listingId ? "📣 Create real campaign for this listing" : "📣 Create draft campaign"}
            </button>
          </>
        ) : null}
      </div>
      {created ? (
        <p className="small" style={{ marginTop: 6, color: "#12B76A" }}>
          {listingId ? (
            <>Real draft campaign created, with this concept&apos;s own copy. Review and launch it from <a href={`/campaigns/${created.id}`}>the campaign</a>.</>
          ) : (
            <>Draft campaign created. Review and launch it from <a href={`/business/${businessId}`}>this business&apos;s plans</a>.</>
          )}
        </p>
      ) : null}
      {error ? <p className="error small" style={{ marginTop: 6 }}>{error}</p> : null}
    </div>
  );
}
