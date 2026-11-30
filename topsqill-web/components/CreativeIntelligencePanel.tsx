"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import type { CreativeIntelligenceBatch, CreativeIntelligenceCategory } from "@/lib/types";

const CONFIDENCE_COLOR: Record<string, string> = { high: "#12B76A", medium: "#B9850A", low: "#8D8AA3" };

const CATEGORY_LABEL: Record<CreativeIntelligenceCategory, string> = {
  creative_similarity: "Creative similarity", overused_message: "Overused message", missing_benefit: "Missing benefit",
  weak_hook: "Weak hook", missing_format: "Missing format", unclear_cta: "Unclear CTA", missing_proof: "Missing proof",
  new_opportunity: "New opportunity",
};

/**
 * Competitive Creative Intelligence (Module 8): compares your own real
 * campaign creative and recorded results (leads, spend, qualified count)
 * against competitor creative patterns already analysed elsewhere in this
 * feature. The point is the comparison is grounded in YOUR real numbers -
 * a competitor's ad still running is never treated as proof it performs well.
 */
export function CreativeIntelligencePanel({ selectedCompetitorIds }: { selectedCompetitorIds: string[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [batch, setBatch] = useState<CreativeIntelligenceBatch | null>(null);
  const [history, setHistory] = useState<CreativeIntelligenceBatch[]>([]);

  useEffect(() => {
    clientApi<{ items: CreativeIntelligenceBatch[] }>("/v1/competitive-intelligence/creative-intelligence").then((r) => setHistory(r.items)).catch(() => {});
  }, []);

  async function analyse() {
    if (!selectedCompetitorIds.length) { setError("Pick at least one tracked competitor above."); return; }
    setBusy(true); setError(""); setBatch(null);
    try {
      const row = await clientApi<CreativeIntelligenceBatch>("/v1/competitive-intelligence/creative-intelligence", {
        method: "POST", body: { competitorIds: selectedCompetitorIds },
      });
      setBatch(row);
      setHistory((h) => [row, ...h]);
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function resolve(batchId: string, findingId: string, status: "approved" | "rejected", setter: (b: CreativeIntelligenceBatch) => void) {
    try {
      const row = await clientApi<CreativeIntelligenceBatch>(`/v1/competitive-intelligence/creative-intelligence/${batchId}/findings/${findingId}/resolve`, { method: "POST", body: { status } });
      setter(row);
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
  }

  const shown = batch ?? history[0] ?? null;

  return (
    <div className="card pad">
      <b>Creative Intelligence</b>
      <p className="small muted" style={{ marginTop: 2, maxWidth: "60ch" }}>
        Compares your own real campaigns (actual creative and actual leads/spend) against competitor creative patterns you&apos;ve already
        analysed - never a guess about how a competitor&apos;s ad performs, since that data was never available to begin with.
      </p>
      <button type="button" className="btn btn-ai" disabled={busy} onClick={analyse} title="Needs at least one of your campaigns with real recorded leads">
        {busy ? "Comparing…" : "🔍 Compare my creative vs. competitors"}
      </button>
      {error ? <p className="error small" style={{ marginTop: 8 }}>{error}</p> : null}

      {shown ? (
        <div className="col" style={{ gap: 10, marginTop: 12 }}>
          {shown.findings.map((f) => {
            const decision = shown.decisions[f.id];
            return (
              <div key={f.id} className="card pad" style={{ borderLeft: "4px solid #6A3FE0" }}>
                <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
                  <b className="small">{CATEGORY_LABEL[f.category] ?? f.category}</b>
                  <span className="pill small" style={{ background: `color-mix(in srgb,${CONFIDENCE_COLOR[f.confidence]} 16%,transparent)`, color: CONFIDENCE_COLOR[f.confidence] }}>{f.confidence} confidence</span>
                </div>
                <div className="col" style={{ gap: 4, marginTop: 6 }}>
                  <p className="small"><b>Observation</b> — {f.observation}</p>
                  <p className="small"><b>Evidence</b> — {f.evidence}</p>
                  <p className="small"><b>Recommendation</b> — {f.recommendation}</p>
                  <p className="small muted"><b>Risk</b> — {f.risk}</p>
                </div>
                <div className="row" style={{ gap: 6, marginTop: 8 }}>
                  <button type="button" className={`btn sm ${decision === "approved" ? "btn-ai" : "btn-g"}`} onClick={() => resolve(shown.id, f.id, "approved", setBatch)}>{decision === "approved" ? "✓ Approved" : "Approve"}</button>
                  <button type="button" className={`btn sm ${decision === "rejected" ? "btn-ai" : "btn-g"}`} onClick={() => resolve(shown.id, f.id, "rejected", setBatch)}>{decision === "rejected" ? "✓ Rejected" : "Reject"}</button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
