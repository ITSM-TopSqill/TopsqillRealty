"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

type Status = {
  building: boolean; acceptedRivals: number; minBudgetInr: number; feePct: number; walletFreeInr: number;
  current: { id: string; name: string; status: string; budgetInr: number; spendInr: number; leads: number; endsAt: string | null } | null;
  log: { kind: string; note: string; ok: boolean; campaignId: string | null; at: string }[];
};

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const STATUS: Record<string, string> = { review: "waiting for review", scheduled: "scheduled", active: "running", paused: "paused" };

/**
 * "Build a campaign with AI": one click, one campaign. AI researches rivals, picks the strategy,
 * writes the ads, picks the best photos/videos, sets the money aside and launches it with AI
 * optimisation on. It never launches anything else on its own.
 * (Kept under its old file name so existing pages need no change.)
 */
export function AutopilotSwitch({ businessId, onStepsPage = false }: { businessId: string; onStepsPage?: boolean }) {
  const [s, setS] = useState<Status | null>(null);
  const [budget, setBudget] = useState(7000);
  const [days, setDays] = useState(21);
  const [yt, setYt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = () => clientApi<Status>(`/v1/autopilot/${businessId}`).then(setS).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, [businessId]); // eslint-disable-line react-hooks/exhaustive-deps
  // While building, check every 10 seconds until it's done.
  useEffect(() => {
    if (!s?.building) return;
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [s?.building]); // eslint-disable-line react-hooks/exhaustive-deps

  async function build() {
    const need = Math.ceil(budget * (1 + (s?.feePct ?? 0) / 100));
    if (!confirm(`Build and launch a campaign with AI: ${inr(budget)} over ${days} days (${inr(need)} set aside from your wallet, including Topsqill's fee)? ${yt.trim() ? " It also runs on YouTube with your video." : ""} Meta${yt.trim() ? " and Google" : ""} still review the ads.`)) return;
    setBusy(true); setErr(null);
    try { setS(await clientApi<Status>(`/v1/autopilot/${businessId}/build`, { method: "POST", body: { budgetInr: budget, days, ...(yt.trim() ? { youtubeUrl: yt.trim() } : {}) } })); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  if (!s) return err ? <p className="error small">{err}</p> : null;
  const last = s.log[0];
  const perDay = days ? budget / days : 0;
  return (
    <section className="card pad" style={{ borderLeft: "4px solid #7C5CFF" }} aria-labelledby="ai-build-h">
      <div className="spread" style={{ flexWrap: "wrap", gap: 10, alignItems: "flex-start" }}>
        <div style={{ maxWidth: "64ch" }}>
          <h3 id="ai-build-h" style={{ fontSize: 17, margin: 0 }}>🤖 Build a campaign with AI</h3>
          <p className="small muted" style={{ margin: "4px 0 0" }}>
            One click, one campaign: AI researches your rivals, picks the best angle, writes the ads, picks your best photos and videos,
            sets the money aside and launches it on Facebook and Instagram with AI optimisation on. It runs once; when the campaign ends
            you decide whether to build the next.
          </p>
        </div>
        {onStepsPage ? null : <Link href={`/my-business/${businessId}/autopilot`} className="btn btn-g">See every step →</Link>}
      </div>

      {s.building ? (
        <p className="small" style={{ marginTop: 10 }} aria-live="polite">⏳ <b>Building…</b> {last?.note}</p>
      ) : s.current ? (
        <p className="small" style={{ marginTop: 10 }}>
          Running now: <Link href={`/campaigns/${s.current.id}`}><b>{s.current.name}</b></Link> · {STATUS[s.current.status] ?? s.current.status} ·
          {" "}{inr(s.current.spendInr)} of {inr(s.current.budgetInr)} spent · {s.current.leads} lead{s.current.leads === 1 ? "" : "s"}
        </p>
      ) : null}

      {!s.building ? (
        <div className="row" style={{ gap: 12, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
          <label className="small">Budget ₹{" "}
            <input type="number" min={s.minBudgetInr} step={500} value={budget} onChange={(e) => setBudget(Number(e.target.value) || 0)} style={{ width: 100 }} disabled={busy} aria-label="Budget in rupees" />
          </label>
          <label className="small">over{" "}
            <input type="number" min={7} max={90} value={days} onChange={(e) => setDays(Number(e.target.value) || 0)} style={{ width: 60 }} disabled={busy} aria-label="Number of days" /> days
          </label>
          <span className="small muted">about {inr(perDay)} a day · wallet: {inr(s.walletFreeInr)} free</span>
          <label className="small" style={{ flexBasis: "100%" }}>Also on YouTube (optional): your video&apos;s YouTube link{" "}
            <input type="url" inputMode="url" placeholder="https://youtu.be/…" value={yt} onChange={(e) => setYt(e.target.value)} style={{ width: 260 }} disabled={busy} aria-label="YouTube video link" />
            <span className="muted"> · YouTube gets about 30% of the budget and needs ₹500 a day of its own.</span>
          </label>
          <button type="button" className="btn btn-ai" disabled={busy || budget < s.minBudgetInr || days < 7 || days > 90}
            onClick={build}>{busy ? "Starting…" : s.current ? "Build another campaign" : "Build and launch"}</button>
        </div>
      ) : null}

      {!s.acceptedRivals ? (
        <p className="small" style={{ marginTop: 8 }}>⚠️ Accept at least one competitor on <Link href="/competitive-intelligence?tab=rivals">Market Intelligence</Link> first, so the ads are built against real rivals.</p>
      ) : null}
      {!s.building && last && (last.kind === "build_failed" || last.kind === "ended") ? (
        <p className="small" style={{ marginTop: 8 }}>{last.ok ? "" : "⚠️ "}{last.note}</p>
      ) : null}
      {err ? <p className="error small" role="alert" style={{ marginTop: 8 }}>{err}</p> : null}
    </section>
  );
}
