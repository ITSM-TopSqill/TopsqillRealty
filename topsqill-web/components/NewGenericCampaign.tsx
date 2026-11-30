"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";

type Recs = { objectives: string[]; conversionEvents: string[] };
type BusinessListing = { id: string; name: string; status: string };

/**
 * Universal Campaign Objectives/Conversion Engine (Sections 5-6): a draft
 * marketing plan limited to the objectives and conversion events the
 * business's own industry supports. Saves as a draft only - see the
 * business detail page for why this doesn't launch to a channel yet.
 */
export function NewGenericCampaign({ businessId, recs }: { businessId: string; recs: Recs }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [objective, setObjective] = useState(recs.objectives[0] ?? "");
  const [conversionEvent, setConversionEvent] = useState(recs.conversionEvents[0] ?? "");
  const [budgetInr, setBudgetInr] = useState(10000);
  const [days, setDays] = useState(15);
  const [notes, setNotes] = useState("");
  const [listings, setListings] = useState<BusinessListing[]>([]);
  const [businessListingId, setBusinessListingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    clientApi<{ items: BusinessListing[] }>(`/v1/business/${businessId}/listings`).then((r) => setListings(r.items)).catch(() => {});
  }, [businessId]);

  async function save() {
    setError("");
    if (!name.trim()) { setError("Give the plan a name."); return; }
    setBusy(true);
    try {
      await clientApi("/v1/business/campaigns", { method: "POST", body: { businessId, businessListingId: businessListingId || undefined, name, objective, conversionEvent, budgetInr, days, notes } });
      router.push(`/business/${businessId}`);
      router.refresh();
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  return (
    <div className="card pad">
      {error ? <p className="error small" style={{ marginBottom: 8 }}>{error}</p> : null}
      <div className="col" style={{ gap: 14 }}>
        <div className="field">
          <label htmlFor="plan-name">Plan name</label>
          <input id="plan-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder="e.g. Festive season push" />
        </div>
        {listings.length ? (
          <div className="field">
            <label htmlFor="plan-listing">Which listing is this for? (optional)</label>
            <select id="plan-listing" value={businessListingId} onChange={(e) => setBusinessListingId(e.target.value)}>
              <option value="">Whole business</option>
              {listings.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="plan-objective">Objective</label>
          <select id="plan-objective" value={objective} onChange={(e) => setObjective(e.target.value)}>
            {recs.objectives.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="plan-conversion">Conversion event to track</label>
          <select id="plan-conversion" value={conversionEvent} onChange={(e) => setConversionEvent(e.target.value)}>
            {recs.conversionEvents.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          <div className="field" style={{ flex: "1 1 160px" }}>
            <label htmlFor="plan-budget">Budget (₹)</label>
            <input id="plan-budget" type="number" min={1} value={budgetInr} onChange={(e) => setBudgetInr(Number(e.target.value))} />
          </div>
          <div className="field" style={{ flex: "1 1 120px" }}>
            <label htmlFor="plan-days">Days</label>
            <input id="plan-days" type="number" min={3} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="plan-notes">Notes (optional)</label>
          <textarea id="plan-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={400} />
        </div>
      </div>
      <button type="button" className="btn btn-ai" disabled={busy} style={{ marginTop: 14 }} onClick={save}>{busy ? "Saving…" : "Save draft plan"}</button>
      <p className="small muted" style={{ marginTop: 8 }}>This saves a draft plan only - it isn&apos;t launched to Meta, Google or any other channel yet.</p>
    </div>
  );
}
