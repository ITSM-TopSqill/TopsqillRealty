"use client";

import { useCallback, useEffect, useState } from "react";
import { clientApi } from "@/lib/api";

type Info = {
  business: string; facebookConnected: boolean; pages: { id: string; name: string }[];
  page: { id: string; name: string | null; status: "requested" | "terms" | "ready" | "declined" | "problem"; error: string | null; termsUrl: string | null } | null;
};

/** Whose name Facebook ads show: the business's own Page once connected and approved, else Topsqill's. */
export function AdPagePicker({ campaignId, fallback, onChange }: { campaignId: string; fallback: string; onChange?: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const url = `/v1/campaigns/${campaignId}/ad-page`;

  const run = useCallback(async (method: "GET" | "POST" | "DELETE", path = "", body?: unknown) => {
    setBusy(true); setError("");
    try {
      const r = await clientApi<Info>(`${url}${path}`, { method, ...(body ? { body } : {}) });
      setInfo(r);
      if (method !== "GET") { setPicking(false); onChange?.(); }
      return r;
    } catch (e) { setError((e as Error).message); return null; }
    finally { setBusy(false); }
  }, [url, onChange]);

  useEffect(() => { clientApi<Info>(url).then(setInfo).catch(() => null); }, [url]);
  useEffect(() => {
    async function onMsg(e: MessageEvent) {
      if (e.origin !== window.location.origin || e.data?.type !== "topsqill-connected" || e.data?.service !== "facebook") return;
      if (e.data?.error) { setError(String(e.data.error)); return; }
      const r = await run("GET");
      // One Page: nothing to choose, so ask for it straight away.
      if (r?.pages.length === 1 && !r.page) await run("POST", "", { pageId: r.pages[0].id }); else setPicking(true);
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [run]);

  if (!info) return null;
  const p = info.page, name = p?.name ?? "your Page";
  const connect = () => { setError(""); if (!window.open("/api/facebook/start", "facebook", "width=520,height=720")) setError("Allow pop-ups for this site, then try again."); };
  const choose = picking || (!p && info.facebookConnected);

  return (
    <div className="small" style={{ margin: "8px 0 0", paddingTop: 8, borderTop: "1px solid var(--line)" }}>
      <b>Ads show as: {p?.status === "ready" ? p.name : fallback}</b>
      {p?.status === "ready" ? <span className="muted"> (your Page)</span> : null}
      {!p && !info.facebookConnected ? <>
        <p className="muted" style={{ margin: "2px 0 6px" }}>Want your own name on the ads? Connect the Facebook Page for {info.business}.</p>
        <button type="button" className="btn btn-o sm" onClick={connect}>Use my Facebook Page</button>
      </> : null}
      {p?.status === "requested" ? <>
        <p style={{ margin: "2px 0 6px" }}>⏳ <b>One step left:</b> approve Topsqill&apos;s request for {name} in Facebook. Look in your Facebook notifications, or in Meta Business settings under Requests.</p>
        <p className="muted" style={{ margin: "0 0 6px" }}>We check every 15 minutes. Campaigns that start before you approve show as {fallback}.</p>
      </> : null}
      {p?.status === "terms" && p.termsUrl ? <p style={{ margin: "2px 0 6px" }}>⚠ <b>One step left:</b> <a href={p.termsUrl} target="_blank" rel="noopener noreferrer">accept Facebook&apos;s lead ads terms</a> for {name}.</p> : null}
      {p?.status === "declined" ? <p style={{ margin: "2px 0 6px" }}>Facebook says Topsqill wasn&apos;t given access to {name}.</p> : null}
      {p?.status === "problem" ? <p style={{ margin: "2px 0 6px" }}>⚠ {name} can&apos;t be used yet{p.error ? `: ${p.error}` : "."}</p> : null}
      {p?.status === "requested" && p.error ? <p className="error" style={{ margin: "0 0 6px" }}>{p.error}</p> : null}
      {choose ? (
        <div className="col" style={{ gap: 6, margin: "4px 0 6px" }}>
          <span className="muted">Choose the Page for {info.business}:</span>
          {info.pages.map((x) => <button key={x.id} type="button" className="btn btn-g sm" disabled={busy} style={{ justifyContent: "flex-start" }} onClick={() => run("POST", "", { pageId: x.id })}>{x.name}{x.id === p?.id ? " ✓" : ""}</button>)}
          <button type="button" className="linklike small" style={{ textAlign: "left" }} onClick={connect}>My Page isn&apos;t here</button>
        </div>
      ) : null}
      {p ? (
        <div className="row" style={{ gap: 12, marginTop: 4, flexWrap: "wrap" }}>
          {p.status !== "ready" && p.status !== "declined" ? <button type="button" className="linklike small" disabled={busy} onClick={() => run("POST", "/check")}>Check now</button> : null}
          {p.status === "declined" ? <button type="button" className="linklike small" disabled={busy} onClick={() => run("POST", "", { pageId: p.id })}>Ask again</button> : null}
          {!picking ? <button type="button" className="linklike small" disabled={busy} onClick={() => (info.facebookConnected ? setPicking(true) : connect())}>Change Page</button> : null}
          <button type="button" className="linklike small" disabled={busy} onClick={() => { if (confirm(`Stop using ${name} for new ads?`)) void run("DELETE"); }}>Remove</button>
        </div>
      ) : null}
      {busy ? <span className="muted" role="status">Checking with Facebook…</span> : null}
      {error ? <p className="error" role="alert" style={{ margin: "4px 0 0" }}>{error}</p> : null}
    </div>
  );
}
