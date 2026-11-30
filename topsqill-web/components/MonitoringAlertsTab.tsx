"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

type Watch = { id: string; searchTerms: string; lastCheckedAt: string | null; checkIntervalHours: number };

const FREQUENCY_OPTIONS = [
  { hours: 1, label: "Every hour" }, { hours: 6, label: "Every 6 hours" },
  { hours: 12, label: "Every 12 hours" }, { hours: 24, label: "Daily" }, { hours: 72, label: "Every 3 days" },
];

/**
 * Monitoring & Alerts (Module 16, spec tab 11): every saved watch and how
 * often it's re-checked. New ads, creative-theme shifts, landing-page
 * changes, emerging-competitor acceptances and competitive-positioning
 * shifts (Module 12) all notify through the same Alerts page - linked
 * here rather than duplicated, since that page already owns delivery
 * preferences (push/email).
 */
export function MonitoringAlertsTab() {
  const [watches, setWatches] = useState<Watch[]>([]);
  const [error, setError] = useState("");

  useEffect(() => { refresh(); }, []);
  function refresh() {
    clientApi<{ items: Watch[] }>("/v1/competitive-intelligence/watches").then((r) => setWatches(r.items)).catch(() => {});
  }

  async function updateFrequency(id: string, checkIntervalHours: number) {
    try { await clientApi(`/v1/competitive-intelligence/watches/${id}/frequency`, { method: "PATCH", body: { checkIntervalHours } }); refresh(); }
    catch (e) { setError((e as Error).message || "Something went wrong."); }
  }

  async function remove(id: string) {
    try { await clientApi(`/v1/competitive-intelligence/watches/${id}`, { method: "DELETE" }); refresh(); }
    catch (e) { setError((e as Error).message || "Something went wrong."); }
  }

  return (
    <div className="card pad">
      <b>Monitoring &amp; Alerts</b>
      <p className="small muted" style={{ marginTop: 2, maxWidth: "60ch" }}>
        New ads, creative-theme shifts, landing-page changes, emerging-competitor acceptances and competitive-positioning shifts all
        notify you here. Save a watch from the Ad Library tab first.
      </p>
      {error ? <p className="error small" style={{ marginTop: 8 }}>{error}</p> : null}
      {watches.length ? (
        <div className="col" style={{ gap: 8, marginTop: 12 }}>
          {watches.map((w) => (
            <div key={w.id} className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="small">{w.searchTerms}{w.lastCheckedAt ? <span className="muted"> · last checked {new Date(w.lastCheckedAt).toLocaleString("en-IN")}</span> : <span className="muted"> · not checked yet</span>}</span>
              <div className="row" style={{ gap: 8 }}>
                <select aria-label={`Check frequency for ${w.searchTerms}`} value={w.checkIntervalHours} onChange={(e) => updateFrequency(w.id, Number(e.target.value))}>
                  {FREQUENCY_OPTIONS.map((f) => <option key={f.hours} value={f.hours}>{f.label}</option>)}
                </select>
                <button type="button" className="linklike small" onClick={() => remove(w.id)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      ) : <p className="small muted" style={{ marginTop: 12 }}>No watched searches yet.</p>}
      <p className="small muted" style={{ marginTop: 16 }}><Link href="/notifications">See all your alerts →</Link></p>
    </div>
  );
}
