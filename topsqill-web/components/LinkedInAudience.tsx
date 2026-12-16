"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";

type Audience = { jobFunctions: number[]; seniorities: number[]; staffSizes: string[]; why?: string };
type Info = {
  audience: Audience; saved: boolean; describe: string; size: number | null; target: number; editable: boolean;
  menu: { jobFunctions: Record<string, string>; seniorities: Record<string, string>; staffSizes: string[] };
};

/** Who sees the campaign on LinkedIn: the AI's pick of job functions, seniority and company size, editable before review. */
export function LinkedInAudience({ campaignId }: { campaignId: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [draft, setDraft] = useState<Audience | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = (i: Info) => { setInfo(i); setDraft(i.audience); };
  useEffect(() => { clientApi<Info>(`/v1/campaigns/${campaignId}/linkedin-audience`).then(apply).catch((e) => setError((e as Error).message)); }, [campaignId]);

  if (error && !info) return <p className="small error" style={{ margin: "8px 0 0" }}>LinkedIn audience: {error}</p>;
  if (!info || !draft) return <p className="small muted" style={{ margin: "8px 0 0" }}>Picking who should see it on LinkedIn…</p>;

  const toggle = <K extends "jobFunctions" | "seniorities" | "staffSizes">(k: K, v: Audience[K][number]) =>
    setDraft((d) => {
      if (!d) return d;
      const list = d[k] as (string | number)[];
      return { ...d, [k]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] };
    });
  const save = async () => {
    setBusy(true); setError(null);
    try { apply(await clientApi<Info>(`/v1/campaigns/${campaignId}/linkedin-audience`, { method: "POST", body: { audience: draft } })); setOpen(false); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const small = info.size !== null && info.size < info.target;
  const chip = (on: boolean) => ({ padding: "3px 9px", borderRadius: 999, fontSize: 12, cursor: "pointer", border: `1px solid ${on ? "var(--vio)" : "var(--line, #ddd)"}`, background: on ? "var(--vio)" : "transparent", color: on ? "#fff" : "inherit" });
  const group = (title: string, k: "jobFunctions" | "seniorities" | "staffSizes", items: [string | number, string][]) => (
    <div style={{ marginTop: 8 }}>
      <div className="small" style={{ fontWeight: 700, marginBottom: 4 }}>{title}</div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {items.map(([v, label]) => {
          const on = (draft[k] as (string | number)[]).includes(v);
          return <button key={String(v)} type="button" onClick={() => toggle(k, v as never)} style={chip(on)} aria-pressed={on}>{label}</button>;
        })}
      </div>
    </div>
  );

  return (
    <div className="card" style={{ marginTop: 8, padding: "10px 12px" }}>
      <div className="small"><b>💼 Who sees it on LinkedIn:</b> {info.describe}{info.size !== null ? <span className="muted"> · about {info.size ? info.size.toLocaleString("en-IN") : "fewer than 300"} people in the area</span> : null}</div>
      {info.audience.why ? <div className="small muted" style={{ marginTop: 2 }}>{info.saved ? "" : "AI's pick: "}{info.audience.why}</div> : null}
      {small ? <div className="small muted" style={{ marginTop: 2 }}>That&apos;s a small audience: at launch Topsqill widens it (company size first, then seniority) until enough people match.</div> : null}
      {info.editable ? (
        open ? (
          <>
            {group("Job function", "jobFunctions", Object.entries(info.menu.jobFunctions).map(([k, v]) => [Number(k), v]))}
            {group("Seniority", "seniorities", Object.entries(info.menu.seniorities).map(([k, v]) => [Number(k), v]))}
            {group("Company size (staff)", "staffSizes", info.menu.staffSizes.map((s) => [s, s]))}
            <p className="small muted" style={{ margin: "8px 0 0" }}>Leave a group empty to not limit by it. Fewer choices reach more people.</p>
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <button type="button" className="btn btn-g sm" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save audience"}</button>
              <button type="button" className="btn btn-o sm" disabled={busy} onClick={() => { setDraft(info.audience); setOpen(false); }}>Cancel</button>
            </div>
          </>
        ) : (
          <button type="button" className="btn btn-o sm" style={{ marginTop: 6 }} onClick={() => setOpen(true)}>Change</button>
        )
      ) : null}
      {error ? <p className="small error" style={{ margin: "6px 0 0" }}>{error}</p> : null}
    </div>
  );
}
