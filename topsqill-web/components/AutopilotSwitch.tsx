"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

type Status = {
  enabled: boolean; monthlyInr: number; days: number; committedInr: number; acceptedRivals: number;
  current: { id: string; name: string; status: string; budgetInr: number; spendInr: number; leads: number; endsAt: string | null } | null;
  log: { kind: string; note: string; ok: boolean; campaignId: string | null; at: string }[];
};

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const STATUS: Record<string, string> = { review: "waiting for review", scheduled: "scheduled", active: "running", paused: "paused" };

/**
 * Autopilot: one switch that researches rivals, writes the ads, launches within a monthly limit,
 * optimises, ends what isn't working and reports weekly. Shows what it's doing and why.
 */
export function AutopilotSwitch({ businessId }: { businessId: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [monthly, setMonthly] = useState(10000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    clientApi<Status>(`/v1/autopilot/${businessId}`).then((r) => { setS(r); setMonthly(r.monthlyInr); }).catch((e) => setErr((e as Error).message));
  }, [businessId]);

  async function set(enabled: boolean) {
    if (!enabled && !confirm("Switch autopilot off? Its running campaign will be paused.")) return;
    setBusy(true); setErr(null);
    try { setS(await clientApi<Status>(`/v1/autopilot/${businessId}`, { method: "PATCH", body: { enabled, monthlyInr: monthly } })); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  if (!s) return err ? <p className="error small">{err}</p> : null;
  const left = Math.max(0, s.monthlyInr - s.committedInr);
  return (
    <section className="card pad" style={{ borderLeft: `4px solid ${s.enabled ? "#12B76A" : "#7C5CFF"}` }} aria-labelledby="autopilot-h">
      <div className="spread" style={{ flexWrap: "wrap", gap: 10, alignItems: "flex-start" }}>
        <div style={{ maxWidth: "62ch" }}>
          <h3 id="autopilot-h" style={{ fontSize: 17, margin: 0 }}>🤖 Autopilot {s.enabled ? <span style={{ color: "#12B76A" }}>· on</span> : null}</h3>
          <p className="small muted" style={{ margin: "4px 0 0" }}>
            Researches your rivals every week, picks the best angle, writes the ads, launches them on Facebook and Instagram within your monthly limit,
            optimises them hourly, ends what isn&apos;t working and starts a fresh angle. You get a weekly report. It never spends past the limit or your wallet.
          </p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link href={`/my-business/${businessId}/autopilot`} className="btn btn-g">See every step →</Link>
        {s.enabled
          ? <button type="button" className="btn btn-o" disabled={busy} onClick={() => set(false)}>{busy ? "…" : "Switch off"}</button>
          : <button type="button" className="btn btn-ai" disabled={busy} onClick={() => set(true)}>{busy ? "Starting…" : "Switch on autopilot"}</button>}
        </div>
      </div>

      <div className="row" style={{ gap: 14, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
        <label className="small">Monthly ad limit ₹{" "}
          <input type="number" min={5000} step={1000} value={monthly} onChange={(e) => setMonthly(Number(e.target.value) || 0)} style={{ width: 110 }} disabled={busy} aria-label="Monthly ad limit in rupees" />
        </label>
        {s.enabled && monthly !== s.monthlyInr ? <button type="button" className="btn btn-g sm" disabled={busy || monthly < 5000} onClick={() => set(true)}>Save limit</button> : null}
        <span className="small muted">{inr(left)} of {inr(s.monthlyInr)} left this month · {s.days}-day campaigns · rivals tracked: {s.acceptedRivals}</span>
      </div>
      {s.enabled && !s.acceptedRivals ? (
        <p className="small" style={{ marginTop: 8 }}>⚠️ Accept at least one competitor on <Link href="/competitive-intelligence">Competitive Intelligence</Link> so autopilot has rivals to research.</p>
      ) : null}

      {s.current ? (
        <p className="small" style={{ marginTop: 10 }}>
          Now: <Link href={`/campaigns/${s.current.id}`}><b>{s.current.name}</b></Link> · {STATUS[s.current.status] ?? s.current.status} ·
          {" "}{inr(s.current.spendInr)} of {inr(s.current.budgetInr)} spent · {s.current.leads} lead{s.current.leads === 1 ? "" : "s"}
        </p>
      ) : s.enabled ? <p className="small muted" style={{ marginTop: 10 }}>Working on the next campaign (it checks every few hours).</p> : null}

      {s.log.length ? (
        <details style={{ marginTop: 8 }} open={s.enabled}>
          <summary className="small" style={{ cursor: "pointer", fontWeight: 700 }}>What autopilot did ({s.log.length})</summary>
          <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 4 }}>
            {s.log.map((l, i) => (
              <li key={i}>
                <span className="muted">{new Date(l.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}:</span>{" "}
                {l.ok ? "" : "⚠️ "}{l.note}{l.campaignId ? <> · <Link href={`/campaigns/${l.campaignId}`}>open</Link></> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {err ? <p className="error small" role="alert" style={{ marginTop: 8 }}>{err}</p> : null}
    </section>
  );
}
