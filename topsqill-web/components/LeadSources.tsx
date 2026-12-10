"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";
import { timeAgo } from "@/lib/format";

export type Source = {
  id: string; businessId?: string | null; source: string; name: string; enabled: boolean; assignRule: string;
  leadCount: number; lastEventAt?: string | null; webhookUrl: string; apiKey?: string;
};
type Delivery = { id: string; status: string; leadId: string | null; error: string | null; at: string };

/** What each platform is called and how it sends leads. */
const PLATFORMS: { id: string; label: string; icon: string; color: string; how: string }[] = [
  { id: "portal_99acres", label: "99acres", icon: "99", color: "#0B5CAB", how: "Send the API details below to your 99acres account manager and ask them to push leads to it." },
  { id: "portal_magicbricks", label: "MagicBricks", icon: "MB", color: "#D8232A", how: "Send the API details below to your MagicBricks account manager and ask them to push leads to it." },
  { id: "portal_housing", label: "Housing.com", icon: "H", color: "#5E23DC", how: "Send the API details below to your Housing.com account manager and ask them to push leads to it." },
  { id: "other", label: "Other portal or tool", icon: "⚡", color: "#E08A00", how: "For Zbrick, SquareYards, NoBroker, a channel partner, a CRM or any tool: send them the API details below. Name the source after them." },
  { id: "website", label: "Your website form", icon: "🌐", color: "#6A3FE0", how: "Have your website POST each form to the API below (name, phone, email, message)." },
  { id: "meta", label: "Facebook and Instagram lead ads", icon: "f", color: "#1877F2", how: "Meta Business Suite → Integrations → Leads access → CRM webhook. Paste the webhook link, and use its last part (after the final /) as the verify token." },
  { id: "google", label: "Google Ads lead forms", icon: "G", color: "#EA4335", how: "Google Ads → Assets → Lead form → Lead delivery → Webhook. Paste the webhook link; any key works." },
  { id: "linkedin", label: "LinkedIn lead gen forms", icon: "in", color: "#0A66C2", how: "Use Zapier or Make: “New LinkedIn lead” → “Webhook POST” to the webhook link." },
  { id: "call", label: "Call tracking (IVR)", icon: "☎", color: "#12B76A", how: "In your IVR (Exotel, Knowlarity, MyOperator) add a missed or answered call webhook to the webhook link." },
];
/** These connect by pasting a webhook link into the platform; the rest get the partner API. */
const WEBHOOK_ONLY = new Set(["meta", "google", "linkedin", "call"]);
const RULES: Record<string, string> = {
  owner: "Every lead comes to me",
  round_robin: "Share in turn across my team",
  locality: "By the locality they asked about",
};
const STATUS: Record<string, [string, string]> = {
  created: ["New lead", "#0E8F57"], duplicate: ["Repeat enquiry (merged)", "#475467"], failed: ["Not saved", "#B42318"], received: ["No lead in it", "#B54708"],
};

export function LeadSources({ initial, apiBase, businessId, businessName }: { initial: Source[]; apiBase: string; businessId?: string; businessName?: string }) {
  const [items, setItems] = useState(initial);
  const [platform, setPlatform] = useState("portal_99acres");
  const [name, setName] = useState("");
  const [rule, setRule] = useState("owner");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [open, setOpen] = useState<string | null>(initial[0]?.id ?? null);
  const [log, setLog] = useState<Record<string, Delivery[]>>({});
  const base = apiBase.replace(/\/$/, "");
  const full = (path: string) => `${base}${path}`;
  const meta = (id: string) => PLATFORMS.find((p) => p.id === id) ?? PLATFORMS.find((p) => p.id === "other")!;
  const replace = (row: Source) => setItems((xs) => xs.map((x) => (x.id === row.id ? { ...x, ...row } : x)));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy("add"); setError("");
    try {
      const row = await clientApi<Source>("/v1/lead-sources", {
        method: "POST", body: { source: platform, name: name.trim() || meta(platform).label, assignRule: rule, ...(businessId ? { businessId } : {}) },
      });
      setItems((xs) => [{ ...row, leadCount: 0 }, ...xs]);
      setOpen(row.id);
      setName("");
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(""); }
  }

  async function act(s: Source, what: "pause" | "resume" | "rotate" | "delete") {
    if (what === "rotate" && !confirm(`Replace the key for "${s.name}"? The old key stops working at once; send the new one to them.`)) return;
    if (what === "delete" && !confirm(`Remove "${s.name}"? Its key stops working at once. Leads it already brought stay on your board.`)) return;
    setBusy(`${what}-${s.id}`); setError("");
    try {
      if (what === "delete") { await clientApi(`/v1/lead-sources/${s.id}`, { method: "DELETE" }); setItems((xs) => xs.filter((x) => x.id !== s.id)); }
      else if (what === "rotate") replace(await clientApi<Source>(`/v1/lead-sources/${s.id}/rotate`, { method: "POST" }));
      else replace(await clientApi<Source>(`/v1/lead-sources/${s.id}`, { method: "PATCH", body: { enabled: what === "resume" } }));
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(""); }
  }

  async function deliveries(s: Source) {
    setBusy(`log-${s.id}`);
    try { const r = await clientApi<{ items: Delivery[] }>(`/v1/lead-sources/${s.id}/events`); setLog((l) => ({ ...l, [s.id]: r.items })); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(""); }
  }

  async function copy(text: string, id: string) {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(""), 1600); } catch { /* visible to copy by hand */ }
  }

  /** What to send to the partner's tech team. */
  function brief(s: Source) {
    return [
      `Lead API for ${businessName ?? "our business"} (Topsqill)`,
      ``,
      `Endpoint: POST ${full("/v1/partner/leads")}`,
      `Header:   X-Api-Key: ${s.apiKey}`,
      `Body (JSON), one lead:`,
      `  { "name": "Asha Verma", "phone": "9876543210", "email": "asha@example.com",`,
      `    "city": "Noida", "locality": "Sector 150", "budget": "80 lakh",`,
      `    "message": "Looking for a 3 BHK", "project_name": "Sky Towers", "externalId": "your-lead-id" }`,
      `Several at once: { "leads": [ {...}, {...} ] } (up to 50).`,
      `Required: name, and a phone or an email. Every other field is optional; portal-style names`,
      `(customer_name, mobile, contact_no, enquiry_id, property_title) also work.`,
      ``,
      `Replies: 201 { "ok": true, "leadId": "...", "duplicate": false }`,
      `         400 what's missing · 401 wrong key · 403 source paused by us.`,
      `Check the key: GET ${full("/v1/partner/ping")} with the same header.`,
    ].join("\n");
  }

  return (
    <div className="col">
      <form className="card pad" onSubmit={add}>
        <h2 style={{ fontSize: 17, marginBottom: 4 }}>Connect a source</h2>
        <p className="small muted" style={{ margin: "0 0 12px" }}>
          Each source gets its own private key. Leads it sends land on {businessName ? <b>{businessName}</b> : "this business"}&apos;s lead board within seconds, scored, with repeat enquiries merged.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 8, marginBottom: 14 }}>
          {PLATFORMS.map((p) => (
            <button type="button" key={p.id} onClick={() => setPlatform(p.id)} className="row"
              aria-pressed={platform === p.id}
              style={{ gap: 8, padding: 10, borderRadius: 12, textAlign: "left", fontWeight: 700, fontSize: 13,
                border: `2px solid ${platform === p.id ? p.color : "var(--line)"}`, background: "var(--card)" }}>
              <span style={{ width: 30, height: 30, borderRadius: 9, background: p.color, color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 12, flex: "none" }}>{p.icon}</span>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
          <div className="field"><label htmlFor="sname">Name</label>
            <input id="sname" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={platform === "other" ? "e.g. Zbrick" : meta(platform).label} />
          </div>
          <div className="field"><label htmlFor="rule">Who gets each lead</label>
            <select id="rule" value={rule} onChange={(e) => setRule(e.target.value)}>
              {Object.entries(RULES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}>
          <button className="btn btn-ai" disabled={!!busy}>{busy === "add" ? "Connecting…" : "Get the key"}</button>
        </div>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}

      <h2 style={{ fontSize: 18, marginTop: 6 }}>Connected ({items.length})</h2>
      {items.length ? items.map((s) => {
        const p = meta(s.source);
        const hook = full(s.webhookUrl);
        const isOpen = open === s.id;
        const api = !WEBHOOK_ONLY.has(s.source) && s.apiKey;
        return (
          <div key={s.id} className="card pad">
            <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
              <span style={{ width: 40, height: 40, borderRadius: 12, background: p.color, color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, flex: "none" }}>{p.icon}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="linklike" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen} style={{ fontWeight: 800, fontSize: 15, background: "none", border: 0, padding: 0, color: "var(--ink)", cursor: "pointer" }}>
                    {s.name} <span className="small muted">{isOpen ? "▴" : "▾"}</span>
                  </button>
                  <span className="pill" style={{ background: s.enabled ? "color-mix(in srgb,#12B76A 15%,transparent)" : "var(--chip)", color: s.enabled ? "#0E8F57" : "var(--ink2)" }}>
                    {s.enabled ? "Active" : "Paused"}
                  </span>
                </div>
                <div className="small muted">
                  {s.leadCount} lead{s.leadCount === 1 ? "" : "s"} · {s.lastEventAt ? `last one ${timeAgo(s.lastEventAt)}` : "waiting for the first lead"} · {RULES[s.assignRule] ?? s.assignRule}
                </div>

                {isOpen ? (
                  <div style={{ marginTop: 10 }}>
                    <p className="small" style={{ margin: "0 0 10px" }}>{p.how}</p>
                    {api ? (
                      <>
                        <Row label="API URL" value={full("/v1/partner/leads")} id={`u-${s.id}`} copied={copied} copy={copy} />
                        <Row label="API key" value={s.apiKey!} id={`k-${s.id}`} copied={copied} copy={copy} secret />
                        <details style={{ marginTop: 8 }}>
                          <summary className="small" style={{ cursor: "pointer", fontWeight: 700 }}>Instructions for their tech team</summary>
                          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, background: "var(--soft)", border: "1px solid var(--line)", borderRadius: 10, padding: 10, marginTop: 8 }}>{brief(s)}</pre>
                          <button type="button" className="btn btn-o sm" onClick={() => copy(brief(s), `b-${s.id}`)}>{copied === `b-${s.id}` ? "Copied" : "Copy instructions"}</button>
                        </details>
                      </>
                    ) : (
                      <Row label="Webhook link" value={hook} id={`h-${s.id}`} copied={copied} copy={copy} />
                    )}
                    <p className="small muted" style={{ margin: "8px 0 0" }}>🔒 Treat the key like a password: anyone who has it can add leads to this board. Replace it if it leaks.</p>

                    <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                      <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={() => deliveries(s)}>{busy === `log-${s.id}` ? "Loading…" : "Recent deliveries"}</button>
                      <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={() => act(s, s.enabled ? "pause" : "resume")}>{s.enabled ? "Pause" : "Resume"}</button>
                      <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={() => act(s, "rotate")}>Replace key</button>
                      <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={() => act(s, "delete")} style={{ color: "#B42318" }}>Remove</button>
                    </div>

                    {log[s.id] ? (
                      log[s.id].length ? (
                        <table className="small" style={{ width: "100%", marginTop: 10, borderCollapse: "collapse" }}>
                          <thead><tr><th style={{ textAlign: "left", padding: 4 }}>When</th><th style={{ textAlign: "left", padding: 4 }}>Result</th><th style={{ textAlign: "left", padding: 4 }}>Detail</th></tr></thead>
                          <tbody>{log[s.id].map((d) => {
                            const [label, color] = STATUS[d.status] ?? [d.status, "var(--ink2)"];
                            return (
                              <tr key={d.id} style={{ borderTop: "1px solid var(--line)" }}>
                                <td style={{ padding: 4, whiteSpace: "nowrap" }}>{timeAgo(d.at)}</td>
                                <td style={{ padding: 4, color, fontWeight: 700 }}>{label}</td>
                                <td style={{ padding: 4 }}>{d.error ?? (d.leadId ? <a href={`/leads?lead=${d.leadId}`}>Open the lead</a> : "")}</td>
                              </tr>
                            );
                          })}</tbody>
                        </table>
                      ) : <p className="small muted" style={{ marginTop: 8 }}>Nothing received yet.</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        );
      }) : (
        <div className="card pad muted small">No sources yet. Pick a portal or tool above to get its key.</div>
      )}
    </div>
  );
}

function Row({ label, value, id, copied, copy, secret }: { label: string; value: string; id: string; copied: string; copy: (t: string, id: string) => void; secret?: boolean }) {
  const [show, setShow] = useState(!secret);
  return (
    <div className="row" style={{ gap: 6, marginTop: 6, alignItems: "center" }}>
      <span className="small muted" style={{ width: 92, flex: "none" }}>{label}</span>
      <code style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: "var(--soft)", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 10px", fontSize: 12.5 }}>
        {show ? value : "•".repeat(Math.min(value.length, 24))}
      </code>
      {secret ? <button type="button" className="btn btn-o sm" onClick={() => setShow((v) => !v)}>{show ? "Hide" : "Show"}</button> : null}
      <button type="button" className="btn btn-o sm" onClick={() => copy(value, id)}>{copied === id ? "Copied" : "Copy"}</button>
    </div>
  );
}
