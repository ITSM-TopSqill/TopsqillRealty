"use client";

import { useCallback, useEffect, useState } from "react";
import { clientApi } from "@/lib/api";

type Audience = { id: string; name: string; kind: "customer_list" | "lookalike" | "form_dropoff"; status: string; people: number; error?: string | null; businessId?: string | null };
type Picked = { include?: string[]; exclude?: string[] };

const STAGES: [string, string][] = [["new", "New"], ["contacted", "Contacted"], ["site_visit", "Visited"], ["negotiation", "In talks"], ["booked", "Bought / booked"], ["lost", "Lost"]];

/**
 * The member's own audiences: lists built from their leads (sent to Facebook only as hashes) and
 * lookalikes of them. Each can be used to show the ads only to those people, or to keep them out.
 */
export function AudiencePicker({ businessId, value, onChange, editable, property }: {
  businessId?: string | null; value: Picked; onChange: (v: Picked) => void; editable: boolean; property: boolean;
}) {
  const [items, setItems] = useState<Audience[]>([]);
  const [minimum, setMinimum] = useState(100);
  const [loadNote, setLoadNote] = useState("");
  const [making, setMaking] = useState(false);
  const [name, setName] = useState("");
  const [stages, setStages] = useState<string[]>([]);
  const [qualifiedOnly, setQualifiedOnly] = useState(false);
  const [thisBusiness, setThisBusiness] = useState(!!businessId);
  const [consent, setConsent] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await clientApi<{ items: Audience[]; minimum: number }>(`/v1/audiences${businessId ? `?business=${businessId}` : ""}`);
      setItems(r.items); setMinimum(r.minimum); setLoadNote("");
    } catch (e) { setLoadNote((e as Error).message); }
  }, [businessId]);
  useEffect(() => { load(); }, [load]);

  const source = { ...(thisBusiness && businessId ? { businessId } : {}), ...(stages.length ? { stages } : {}), ...(qualifiedOnly ? { qualifiedOnly } : {}) };
  useEffect(() => {
    if (!making) return;
    const t = setTimeout(async () => {
      try { setCount((await clientApi<{ people: number }>("/v1/audiences/preview", { method: "POST", body: { source } })).people); } catch { setCount(null); }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [making, stages.join(), qualifiedOnly, thisBusiness]);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label); setErr("");
    try { await fn(); await load(); } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  const mode = (id: string) => (value.include?.includes(id) ? "include" : value.exclude?.includes(id) ? "exclude" : "");
  const setMode = (id: string, m: string) => {
    const include = (value.include ?? []).filter((x) => x !== id), exclude = (value.exclude ?? []).filter((x) => x !== id);
    if (m === "include") include.push(id);
    if (m === "exclude") exclude.push(id);
    onChange({ ...(include.length ? { include } : {}), ...(exclude.length ? { exclude } : {}) });
  };

  return (
    <div>
      <h3 style={{ fontSize: 14, marginBottom: 4 }}>Your own audiences</h3>
      <p className="muted small" style={{ marginBottom: 8 }}>
        Built from your leads. Phone numbers and emails are scrambled (hashed) before they go to Facebook, which matches them to accounts without seeing them.
        {property ? " Property ads under Meta's housing rules can't use lookalikes." : ""}
      </p>
      {loadNote ? <p className="muted small">{loadNote}</p> : null}

      {items.length ? (
        <div style={{ display: "grid", gap: 6 }}>
          {items.map((a) => (
            <div key={a.id} className="small" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "6px 0", borderTop: "1px solid var(--line)" }}>
              <select aria-label={`Use ${a.name}`} value={mode(a.id)} disabled={!editable || a.status === "failed"} onChange={(e) => setMode(a.id, e.target.value)} style={{ minWidth: 150 }}>
                <option value="">Not used</option>
                <option value="include">Show only to them</option>
                <option value="exclude">Never show to them</option>
              </select>
              <span style={{ flex: 1, minWidth: 180 }}>
                <b>{a.name}</b>
                <span className="muted"> · {a.kind === "lookalike" ? "lookalike" : a.kind === "form_dropoff" ? "warm: opened your form" : `${a.people.toLocaleString("en-IN")} people`} · {a.status === "ready" ? "ready" : a.status === "failed" ? <span className="error">{a.error ?? "failed"}</span> : "Facebook is matching them (up to a few hours)"}</span>
                {a.kind === "customer_list" && a.people < minimum && a.status !== "failed" ? <span className="muted"> · under {minimum}: too few for Facebook to show ads to yet</span> : null}
              </span>
              {a.kind === "customer_list" && a.status !== "failed" ? (
                <>
                  <button type="button" className="btn btn-g sm" disabled={!!busy} onClick={() => run(`r${a.id}`, () => clientApi(`/v1/audiences/${a.id}/refresh`, { method: "POST" }))}>{busy === `r${a.id}` ? "…" : "Update from leads"}</button>
                  {a.people >= minimum ? (
                    <button type="button" className="btn btn-g sm" disabled={!!busy} onClick={() => run(`l${a.id}`, () => clientApi(`/v1/audiences/${a.id}/lookalike`, { method: "POST", body: { ratioPct: 1 } }))}>{busy === `l${a.id}` ? "…" : "+ People like them"}</button>
                  ) : null}
                </>
              ) : null}
              <button type="button" className="btn btn-g sm" aria-label={`Delete ${a.name}`} disabled={!!busy} onClick={() => { if (confirm(`Delete "${a.name}"? It's removed from Facebook too.`)) run(`d${a.id}`, () => clientApi(`/v1/audiences/${a.id}`, { method: "DELETE" })); }}>Delete</button>
            </div>
          ))}
        </div>
      ) : !loadNote ? <p className="muted small">No audiences yet.</p> : null}

      {!making ? (
        <button type="button" className="btn btn-o sm" style={{ marginTop: 8 }} onClick={() => setMaking(true)}>+ Build an audience from my leads</button>
      ) : (
        <div className="card" style={{ padding: 12, marginTop: 8, display: "grid", gap: 10 }}>
          <div className="field">
            <label htmlFor="audName">Audience name</label>
            <input id="audName" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Past customers" />
          </div>
          <div className="small">
            <b>Which leads</b> <span className="muted">(none ticked = all stages)</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
              {STAGES.map(([k, label]) => {
                const on = stages.includes(k);
                return <button key={k} type="button" className={on ? "chip on" : "chip"} style={{ height: 30 }} aria-pressed={on}
                  onClick={() => setStages(on ? stages.filter((x) => x !== k) : [...stages, k])}>{label}</button>;
              })}
            </div>
          </div>
          <label className="small" style={{ display: "flex", gap: 6, fontWeight: 400 }}><input type="checkbox" checked={qualifiedOnly} onChange={(e) => setQualifiedOnly(e.target.checked)} /> Only qualified leads</label>
          {businessId ? <label className="small" style={{ display: "flex", gap: 6, fontWeight: 400 }}><input type="checkbox" checked={thisBusiness} onChange={(e) => setThisBusiness(e.target.checked)} /> Only this business&apos;s leads</label> : null}
          <p className="small" style={{ margin: 0 }}>{count == null ? "Counting…" : <><b>{count.toLocaleString("en-IN")}</b> {count === 1 ? "person" : "people"} with a phone or email{count < minimum ? <span className="muted"> · Facebook needs about {minimum} matched people before it shows ads to a list</span> : null}</>}</p>
          <label className="small" style={{ display: "flex", gap: 6, fontWeight: 400, alignItems: "flex-start" }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3 }} />
            These people gave me their details and agreed to hear from me. I&apos;m allowed to use them for advertising.
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn btn-ai sm" disabled={!!busy || !consent || !name.trim() || !count}
              onClick={() => run("create", async () => {
                await clientApi("/v1/audiences", { method: "POST", body: { name, source, consent } });
                setMaking(false); setName(""); setStages([]); setQualifiedOnly(false); setConsent(false);
              })}>{busy === "create" ? "Sending to Facebook…" : "Build audience"}</button>
            <button type="button" className="btn btn-g sm" onClick={() => setMaking(false)}>Cancel</button>
          </div>
          {!busy && (!name.trim() || !consent || count === 0) ? (
            <p className="small muted" style={{ margin: 0 }}>
              To build it: {[!name.trim() && "give the audience a name", count === 0 && "pick leads that have a phone or email", !consent && "tick the box confirming you may use their details"].filter(Boolean).join(", ")}.
            </p>
          ) : null}
        </div>
      )}
      {err ? <p className="error small" role="alert" style={{ marginTop: 6 }}>{err}</p> : null}
    </div>
  );
}
