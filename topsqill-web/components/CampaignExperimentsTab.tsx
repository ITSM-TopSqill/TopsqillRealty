"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

type Business = { id: string; name: string };
type GenericCampaign = {
  id: string; name: string; objective: string; conversionEvent: string;
  budgetInr: number; days: number; status: string; sourceConceptId: string | null;
};

/**
 * Campaign Experiments (Module 16, spec tab 9): the draft campaigns this
 * feature has prepared from approved creative concepts, per business.
 * Still only ever drafts - Topsqill doesn't launch non-real-estate
 * campaigns to any channel yet (see business/generic-campaigns.service.ts).
 */
export function CampaignExperimentsTab() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessId, setBusinessId] = useState("");
  const [campaigns, setCampaigns] = useState<GenericCampaign[]>([]);

  useEffect(() => {
    clientApi<{ items: Business[] }>("/v1/business").then((r) => { setBusinesses(r.items); if (r.items[0]) setBusinessId(r.items[0].id); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!businessId) return;
    clientApi<{ items: GenericCampaign[] }>(`/v1/business/${businessId}/campaigns`).then((r) => setCampaigns(r.items)).catch(() => {});
  }, [businessId]);

  return (
    <div className="card pad">
      <b>Campaign Experiments</b>
      <p className="small muted" style={{ marginTop: 2 }}>Draft marketing plans prepared from approved creative concepts, or added by hand - review and refine them from the business page before launch.</p>
      {businesses.length ? (
        <div className="field" style={{ marginTop: 8 }}>
          <label htmlFor="ce-biz">Business profile</label>
          <select id="ce-biz" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
            {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      ) : <p className="small muted" style={{ marginTop: 8 }}>Add a business profile first.</p>}

      {campaigns.length ? (
        <div className="col" style={{ gap: 8, marginTop: 12 }}>
          {campaigns.map((c) => (
            <div key={c.id} className="card pad">
              <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
                <b className="small">{c.name}</b>
                <span className="pill small">{c.status}</span>
              </div>
              <p className="small muted" style={{ marginTop: 4 }}>
                {c.objective} · tracking {c.conversionEvent} · ₹{c.budgetInr.toLocaleString("en-IN")} over {c.days} days
                {c.sourceConceptId ? " · from an approved creative concept" : ""}
              </p>
            </div>
          ))}
        </div>
      ) : businessId ? <p className="small muted" style={{ marginTop: 12 }}>No draft campaigns yet for this business.</p> : null}
      {businessId ? <p className="small muted" style={{ marginTop: 16 }}><Link href={`/business/${businessId}`}>Open this business&apos;s full page →</Link></p> : null}
    </div>
  );
}
