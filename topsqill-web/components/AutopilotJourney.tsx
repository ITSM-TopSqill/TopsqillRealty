"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

type StepState = "done" | "active" | "waiting" | "todo";
type Step = {
  key: string; title: string; state: StepState; summary: string;
  facts: { label: string; value: string }[]; items?: string[]; at?: string | null; link?: { label: string; href: string };
};
type Journey = {
  businessId: string; businessName: string; enabled: boolean; checkedAt: string | null; nextCheckAt: string | null;
  steps: Step[]; currentKey: string | null; headline: string;
  campaigns: { id: string; name: string; status: string; budgetInr: number; spendInr: number; leads: number; launchedAt: string | null; endsAt: string | null }[];
};
type Log = { log: { kind: string; note: string; ok: boolean; campaignId: string | null; at: string }[] };

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const when = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const date = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

const LOOK: Record<StepState, { color: string; bg: string; label: string }> = {
  done: { color: "#12B76A", bg: "#ECFDF3", label: "Done" },
  active: { color: "#7C5CFF", bg: "#F3F0FF", label: "In progress" },
  waiting: { color: "#B54708", bg: "#FFFAEB", label: "Waiting" },
  todo: { color: "#98A2B3", bg: "transparent", label: "Not yet" },
};
const CAMPAIGN_STATUS: Record<string, string> = { review: "In review", scheduled: "Scheduled", active: "Running", paused: "Paused", completed: "Ended", rejected: "Turned down", cancelled: "Cancelled" };

/** The Autopilot page: every step it goes through, where it is now and what each step produced. */
export function AutopilotJourney({ businessId }: { businessId: string }) {
  const [j, setJ] = useState<Journey | null>(null);
  const [log, setLog] = useState<Log["log"]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([clientApi<Journey>(`/v1/autopilot/${businessId}/journey`), clientApi<Log>(`/v1/autopilot/${businessId}`)]);
      setJ(a); setLog(b.log); setErr(null); setUpdated(new Date());
    } catch (e) { setErr((e as Error).message); }
  }, [businessId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  if (!j) return err ? <p className="error" role="alert">{err}</p> : <p className="muted">Loading autopilot…</p>;
  const doneCount = j.steps.filter((s) => s.state === "done").length;
  const current = j.steps.find((s) => s.key === j.currentKey);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {/* Where it is now */}
      <section className="card pad" style={{ borderLeft: `4px solid ${j.enabled ? (current ? LOOK[current.state].color : "#12B76A") : "#98A2B3"}` }} aria-live="polite">
        <div className="spread" style={{ flexWrap: "wrap", gap: 10, alignItems: "flex-start" }}>
          <div>
            <p className="small muted" style={{ margin: 0 }}>🤖 Autopilot · {j.enabled ? <b style={{ color: "#12B76A" }}>on</b> : <b>off</b>}</p>
            <h2 style={{ fontSize: 20, margin: "4px 0" }}>{j.headline}</h2>
            {current ? <p className="small" style={{ margin: 0, maxWidth: "70ch" }}>{current.summary}</p> : null}
          </div>
          <div className="small muted" style={{ textAlign: "right" }}>
            <div>Step {Math.min(doneCount + 1, j.steps.length)} of {j.steps.length}</div>
            {j.checkedAt ? <div>Last pass: {when(j.checkedAt)}</div> : null}
            {j.nextCheckAt ? <div>Next pass: about {when(j.nextCheckAt)}</div> : null}
            {updated ? <div>Page updated {when(updated.toISOString())}</div> : null}
          </div>
        </div>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={j.steps.length} aria-valuenow={doneCount} aria-label="Steps done"
          style={{ display: "flex", gap: 4, marginTop: 12 }}>
          {j.steps.map((s) => <span key={s.key} title={`${s.title}: ${LOOK[s.state].label}`} style={{ flex: 1, height: 6, borderRadius: 3, background: s.state === "todo" ? "#EAECF0" : LOOK[s.state].color }} />)}
        </div>
        {!j.enabled ? <p className="small" style={{ marginTop: 10 }}>Switch it on from the <Link href={`/my-business/${businessId}?tab=campaigns`}>Campaigns tab</Link>.</p> : null}
      </section>

      {/* The steps */}
      <section aria-label="Autopilot steps">
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {j.steps.map((s, n) => {
            const look = LOOK[s.state];
            const isCurrent = s.key === j.currentKey;
            const hasMore = s.facts.length > 0 || (s.items?.length ?? 0) > 0 || !!s.link;
            const expanded = open[s.key] ?? (isCurrent || s.state === "waiting");
            const last = n === j.steps.length - 1;
            return (
              <li key={s.key} style={{ display: "grid", gridTemplateColumns: "36px 1fr", gap: 12 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <span aria-hidden style={{
                    width: 30, height: 30, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 14, fontWeight: 700,
                    background: s.state === "todo" ? "#fff" : look.color, color: s.state === "todo" ? look.color : "#fff",
                    border: `2px solid ${look.color}`, boxShadow: isCurrent ? `0 0 0 4px ${look.bg === "transparent" ? "#F2F4F7" : look.bg}` : undefined,
                  }}>{s.state === "done" ? "✓" : s.state === "waiting" ? "!" : n + 1}</span>
                  {!last ? <span aria-hidden style={{ flex: 1, width: 2, minHeight: 16, background: s.state === "done" ? "#12B76A" : "#EAECF0" }} /> : null}
                </div>
                <div className="card" style={{ padding: "10px 14px", marginBottom: 12, background: isCurrent ? look.bg : undefined, borderColor: isCurrent ? look.color : undefined }}>
                  <button type="button" onClick={() => hasMore && setOpen((o) => ({ ...o, [s.key]: !expanded }))} aria-expanded={hasMore ? expanded : undefined}
                    style={{ all: "unset", cursor: hasMore ? "pointer" : "default", display: "block", width: "100%" }}>
                    <span className="spread" style={{ gap: 8, alignItems: "baseline", display: "flex" }}>
                      <b style={{ fontSize: 15 }}>{s.title}</b>
                      <span className="small" style={{ color: look.color, fontWeight: 700, whiteSpace: "nowrap" }}>
                        {look.label}{s.at ? <span className="muted" style={{ fontWeight: 400 }}> · {date(s.at)}</span> : null}{hasMore ? <span aria-hidden> {expanded ? "▴" : "▾"}</span> : null}
                      </span>
                    </span>
                    <span className="small" style={{ display: "block", margin: "4px 0 0", color: s.state === "todo" ? "#667085" : undefined }}>{s.summary}</span>
                  </button>
                  {hasMore && expanded ? (
                    <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                      {s.facts.length ? (
                        <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 14px", margin: 0 }} className="small">
                          {s.facts.map((f) => <Fragment key={f.label}><dt className="muted">{f.label}</dt><dd style={{ margin: 0 }}>{f.value}</dd></Fragment>)}
                        </dl>
                      ) : null}
                      {s.items?.length ? (
                        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 3 }}>
                          {s.items.map((x, k) => <li key={k}>{x}</li>)}
                        </ul>
                      ) : null}
                      {s.link ? <Link href={s.link.href} className="small">{s.link.label} →</Link> : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Campaigns it ran */}
      <section className="card pad">
        <h3 style={{ fontSize: 16, margin: "0 0 8px" }}>Campaigns autopilot ran</h3>
        {j.campaigns.length ? (
          <div style={{ overflowX: "auto" }}>
            <table className="small" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr style={{ textAlign: "left" }} className="muted">
                <th style={{ padding: "4px 8px 4px 0" }}>Campaign</th><th style={{ padding: 4 }}>Status</th><th style={{ padding: 4 }}>Dates</th>
                <th style={{ padding: 4, textAlign: "right" }}>Spent</th><th style={{ padding: 4, textAlign: "right" }}>Enquiries</th><th style={{ padding: 4, textAlign: "right" }}>Per enquiry</th>
              </tr></thead>
              <tbody>
                {j.campaigns.map((c) => (
                  <tr key={c.id} style={{ borderTop: "1px solid #EAECF0" }}>
                    <td style={{ padding: "6px 8px 6px 0" }}><Link href={`/campaigns/${c.id}`}>{c.name}</Link></td>
                    <td style={{ padding: 4 }}>{CAMPAIGN_STATUS[c.status] ?? c.status}</td>
                    <td style={{ padding: 4, whiteSpace: "nowrap" }}>{c.launchedAt ? date(c.launchedAt) : "—"}{c.endsAt ? ` – ${date(c.endsAt)}` : ""}</td>
                    <td style={{ padding: 4, textAlign: "right" }}>{inr(c.spendInr)} / {inr(c.budgetInr)}</td>
                    <td style={{ padding: 4, textAlign: "right" }}>{c.leads}</td>
                    <td style={{ padding: 4, textAlign: "right" }}>{c.leads ? inr(c.spendInr / c.leads) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="small muted" style={{ margin: 0 }}>None yet.</p>}
      </section>

      {/* Everything it did */}
      {log.length ? (
        <section className="card pad">
          <h3 style={{ fontSize: 16, margin: "0 0 8px" }}>What autopilot did</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
            {log.map((l, k) => (
              <li key={k}>
                <span className="muted">{when(l.at)}:</span> {l.ok ? "" : "⚠️ "}{l.note}
                {l.campaignId ? <> · <Link href={`/campaigns/${l.campaignId}`}>open</Link></> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {err ? <p className="error small" role="alert">{err}</p> : null}
    </div>
  );
}
