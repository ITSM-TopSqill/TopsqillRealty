"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import type { AutonomousGrowthConfig, AutonomousGrowthMode, AutonomousGrowthRun } from "@/lib/types";

const INTERVAL_OPTIONS = [
  { days: 1, label: "Daily" }, { days: 3, label: "Every 3 days" }, { days: 7, label: "Weekly" }, { days: 14, label: "Every 2 weeks" }, { days: 30, label: "Monthly" },
];

const MODE_OPTIONS: { value: AutonomousGrowthMode; label: string; hint: string }[] = [
  { value: "recommendations", label: "Research + recommendations", hint: "Market gaps, strategies and audience segments" },
  { value: "research_only", label: "Research only", hint: "Market-gap opportunities only - no strategy/audience generation" },
];

const STATUS_COLOR: Record<string, string> = { completed: "#12B76A", skipped: "#8D8AA3", failed: "#D92D20" };

/**
 * Autonomous Growth Strategist (Module 13): with this on, the same Market
 * Gap -> Strategy -> Audience pipeline the member can trigger by hand
 * above runs on its own, on a schedule, and notifies them when there's
 * something new. Never auto-applies anything - everything it finds still
 * lands in the normal approve/reject queues.
 */
export function AutonomousGrowthPanel({ businessId }: { businessId: string }) {
  const [config, setConfig] = useState<AutonomousGrowthConfig | null>(null);
  const [runs, setRuns] = useState<AutonomousGrowthRun[]>([]);
  const [intervalDays, setIntervalDays] = useState(7);
  const [mode, setMode] = useState<AutonomousGrowthMode>("recommendations");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!businessId) return;
    clientApi<AutonomousGrowthConfig>(`/v1/competitive-intelligence/autonomous-growth?businessId=${encodeURIComponent(businessId)}`)
      .then((c) => { setConfig(c); setIntervalDays(c.intervalDays); setMode(c.mode); }).catch(() => {});
    clientApi<{ items: AutonomousGrowthRun[] }>(`/v1/competitive-intelligence/autonomous-growth/runs?businessId=${encodeURIComponent(businessId)}`)
      .then((r) => setRuns(r.items)).catch(() => {});
  }, [businessId]);

  async function setEnabled(enabled: boolean) {
    setBusy(true); setError("");
    try {
      const c = await clientApi<AutonomousGrowthConfig>("/v1/competitive-intelligence/autonomous-growth", { method: "PATCH", body: { businessId, enabled, intervalDays, mode } });
      setConfig(c);
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function saveInterval(days: number) {
    setIntervalDays(days);
    if (!config?.enabled) return;
    setBusy(true); setError("");
    try {
      const c = await clientApi<AutonomousGrowthConfig>("/v1/competitive-intelligence/autonomous-growth", { method: "PATCH", body: { businessId, enabled: true, intervalDays: days, mode } });
      setConfig(c);
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function saveMode(next: AutonomousGrowthMode) {
    setMode(next);
    if (!config?.enabled) return;
    setBusy(true); setError("");
    try {
      const c = await clientApi<AutonomousGrowthConfig>("/v1/competitive-intelligence/autonomous-growth", { method: "PATCH", body: { businessId, enabled: true, intervalDays, mode: next } });
      setConfig(c);
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  if (!config) return null;

  return (
    <div className="card pad">
      <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <b>🤖 Autonomous Growth Strategist</b>
          <p className="small muted" style={{ marginTop: 2, maxWidth: "60ch" }}>
            Runs market-gap, strategy and audience analysis on its own schedule and notifies you when it finds something -
            every suggestion still waits in your review queue, nothing launches on its own.
          </p>
        </div>
        <label className="row" style={{ gap: 6, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={config.enabled} disabled={busy} onChange={(e) => setEnabled(e.target.checked)} />
          <span className="small">{config.enabled ? "On" : "Off"}</span>
        </label>
      </div>

      <div className="row" style={{ gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
        <label htmlFor="ags-interval" className="small muted">How often</label>
        <select id="ags-interval" value={intervalDays} disabled={busy} onChange={(e) => saveInterval(Number(e.target.value))}>
          {INTERVAL_OPTIONS.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
        </select>
        {config.lastRunAt ? <span className="small muted">Last ran {new Date(config.lastRunAt).toLocaleString("en-IN")}</span> : <span className="small muted">Hasn&apos;t run yet</span>}
      </div>

      <div className="row" style={{ gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
        <label htmlFor="ags-mode" className="small muted">Mode</label>
        <select id="ags-mode" value={mode} disabled={busy} onChange={(e) => saveMode(e.target.value as AutonomousGrowthMode)}>
          {MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span className="small muted">{MODE_OPTIONS.find((o) => o.value === mode)?.hint}</span>
      </div>
      {error ? <p className="error small" style={{ marginTop: 8 }}>{error}</p> : null}

      {runs.length ? (
        <div className="col" style={{ gap: 6, marginTop: 12 }}>
          <span className="small muted">Recent runs</span>
          {runs.map((r) => (
            <div key={r.id} className="spread" style={{ gap: 8 }}>
              <span className="small">{r.reason ?? r.status}</span>
              <span className="pill small" style={{ background: `color-mix(in srgb,${STATUS_COLOR[r.status]} 16%,transparent)`, color: STATUS_COLOR[r.status] }}>
                {new Date(r.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
