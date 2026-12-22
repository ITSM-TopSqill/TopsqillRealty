"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";

type Kind = "csv" | "excel" | "pdf" | "video";
type Row = { row: number; name: string; description: string; fields: Record<string, unknown>; issues: string[]; duplicate?: boolean };
type Preview = { group: string; total: number; ready: number; duplicates?: number; rows: Row[]; note?: string };

/** How a row's price will be saved, in words the member recognises. */
function priceText(f: Record<string, unknown>) {
  const amount = f.priceInr === undefined || f.priceInr === null || f.priceInr === "" ? null : Number(f.priceInr);
  if (f.priceType === "quote_on_request" || amount === null) return "On request";
  const formatted = `₹${amount.toLocaleString("en-IN")}`;
  return f.priceType === "starting_from" ? `From ${formatted}` : formatted;
}

const OPTIONS: { kind: Kind | "video"; label: string; hint: string; accept?: string }[] = [
  { kind: "csv", label: "CSV", hint: "One row per listing. Headers like name, price, description.", accept: ".csv,text/csv" },
  { kind: "excel", label: "Excel", hint: "A .xlsx sheet, first sheet, one row per listing.", accept: ".xlsx" },
  { kind: "pdf", label: "PDF catalogue", hint: "AI reads the text and drafts one listing per product. Check every row.", accept: ".pdf,application/pdf" },
  { kind: "video", label: "Video", hint: "Your own short video (up to 5 minutes). Topsqill reads the speech and the pictures and drafts listings.", accept: "video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" },
];

const MAX_FILE = 1_200_000;
const MAX_VIDEO = 15 * 1024 * 1024;

/** Reads a file as base64 (no data: prefix), for sending in a JSON body. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Could not read that file."));
    r.readAsDataURL(file);
  });
}

/**
 * Bring listings in from a file: pick the kind, check the preview, fix or remove rows,
 * then save the kept rows as drafts. Nothing goes live until a photo is added and it is published.
 */
export function BusinessListingImport({ businessId, onSaved }: { businessId: string; onSaved: () => void }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);

  function reset() { setKind(null); setPreview(null); setRows([]); setError(""); setBusy(false); }

  async function onFile(k: Kind | "video", file: File | undefined) {
    if (!file) return;
    setError(""); setNote("");
    const limit = k === "video" ? MAX_VIDEO : MAX_FILE;
    if (file.size > limit) {
      setError(k === "video" ? "That video is larger than 15 MB. Trim it, or export it at a lower quality." : "That file is larger than 1 MB. Split it into smaller files, or remove images from it.");
      return;
    }
    setBusy(true);
    try {
      const data = await readBase64(file);
      const p = k === "video"
        ? await clientApi<Preview>(`/v1/business/${businessId}/listings/import/video`, { method: "POST", body: { data } })
        : await clientApi<Preview>(`/v1/business/${businessId}/listings/import/preview`, { method: "POST", body: { kind: k, data } });
      setPreview(p); setRows(p.rows);
    } catch (e) { setError((e as Error).message || "Could not read that file."); }
    finally { setBusy(false); }
  }

  function patchRow(i: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  async function save() {
    if (!keep.length) { setError("Nothing new to save. Every row is already listed, or has no name."); return; }
    setBusy(true); setError("");
    try {
      const out = await clientApi<{ created: number; skipped: number }>(`/v1/business/${businessId}/listings/import/commit`, {
        method: "POST",
        body: { items: keep.map((r) => ({ name: r.name.trim(), description: r.description, fields: r.fields })) },
      });
      setNote(`Saved ${out.created} ${out.created === 1 ? "listing" : "listings"} as drafts${out.skipped ? `, skipped ${out.skipped} already listed or unnamed` : ""}. Add photos and publish them from the list below.`);
      reset();
      onSaved();
    } catch (e) { setError((e as Error).message || "Could not save the listings."); }
    finally { setBusy(false); }
  }

  const keep = rows.filter((r) => r.name.trim() && !r.duplicate);
  const duplicates = rows.filter((r) => r.duplicate).length;
  const ready = rows.filter((r) => !r.issues.length && !r.duplicate).length;
  const needsFix = rows.filter((r) => r.issues.length && !r.duplicate).length;

  return (
    <div className="card bf" style={{ marginTop: 14, boxShadow: "none" }}>
      <div className="bf-head">
        <div>
          <h2>Import listings</h2>
          <p>Bring a whole catalogue in at once. You check every row first, and the listings are saved as drafts.</p>
        </div>
      </div>
      <div className="bf-body">
        {!kind ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            {OPTIONS.map((o) => (
              <button key={o.kind} type="button" onClick={() => setKind(o.kind as Kind)} className="card"
                style={{ padding: "12px 14px", textAlign: "left", boxShadow: "none", cursor: "pointer" }}>
                <b style={{ fontSize: 14 }}>{o.label}</b>
                <div className="small muted" style={{ lineHeight: 1.3, marginTop: 4 }}>{o.hint}</div>
              </button>
            ))}
          </div>
        ) : !preview ? (
          <div className="col" style={{ gap: 8 }}>
            <p className="small"><b>{OPTIONS.find((o) => o.kind === kind)?.label}</b> file, {kind === "video" ? "up to 15 MB and 5 minutes" : "up to 1 MB"}.</p>
            <input type="file" accept={OPTIONS.find((o) => o.kind === kind)?.accept} disabled={busy}
              onChange={(e) => onFile(kind, e.target.files?.[0])} />
            {busy ? <p className="small muted">{kind === "video" ? "Reading the video: its speech and pictures. This can take a minute." : "Reading the file…"}</p> : null}
            <div><button type="button" className="btn btn-g sm" onClick={reset}>Back</button></div>
          </div>
        ) : (
          <div className="col" style={{ gap: 10 }}>
            {preview.note ? <p className="small muted">{preview.note}</p> : null}
            <p className="small">
              <b>{rows.length}</b> {rows.length === 1 ? "listing" : "listings"} found. <b>{ready}</b> ready
              {needsFix ? <>, <b>{needsFix}</b> need a fix (saved as drafts, fix them with Edit)</> : null}
              {duplicates ? <>, <b>{duplicates}</b> already listed (skipped)</> : null}.
              Edit a name or description below, or remove a row you don&apos;t want.
            </p>
            <div style={{ overflowX: "auto" }}>
              <table className="tbl" style={{ width: "100%", fontSize: 13 }}>
                <thead><tr><th style={{ textAlign: "left" }}>#</th><th style={{ textAlign: "left" }}>Name</th><th style={{ textAlign: "left" }}>Description</th><th style={{ textAlign: "left" }}>Price</th><th style={{ textAlign: "left" }}>Check</th><th /></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.row}-${i}`} style={{ borderTop: "1px solid var(--line)", verticalAlign: "top" }}>
                      <td>{r.row}</td>
                      <td style={{ minWidth: 160 }}><input aria-label={`Name for row ${r.row}`} value={r.name} onChange={(e) => patchRow(i, { name: e.target.value })} style={{ width: "100%" }} /></td>
                      <td style={{ minWidth: 220 }}><input aria-label={`Description for row ${r.row}`} value={r.description} onChange={(e) => patchRow(i, { description: e.target.value })} style={{ width: "100%" }} /></td>
                      <td style={{ whiteSpace: "nowrap" }}>{priceText(r.fields)}</td>
                      <td style={{ color: r.duplicate ? "var(--ink3)" : r.issues.length ? "var(--red)" : "var(--ink3)", minWidth: 180 }}>
                        {r.duplicate ? "Already listed, will be skipped" : r.issues.length ? r.issues.join("; ") : "Ready"}
                      </td>
                      <td><button type="button" className="btn btn-g sm" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length >= 300 ? <p className="small muted">Only the first 300 rows are read. Import the rest from a second file.</p> : null}
          </div>
        )}
        {error ? <p className="small" style={{ color: "var(--red)", marginTop: 10 }}>{error}</p> : null}
        {note ? <p className="small" style={{ color: "var(--green, #15803d)", marginTop: 10 }}>{note}</p> : null}
      </div>
      {kind ? (
        <div className="bf-bar">
          <span className="small muted">{preview ? "Nothing is published. Drafts need a photo before they can go live." : ""}</span>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-g" onClick={reset}>Cancel</button>
            {preview ? (
              <button type="button" className="btn btn-ai" disabled={busy || !keep.length} onClick={save}>
                {busy ? "Saving…" : keep.length ? `Save ${keep.length} as drafts` : "Nothing new to save"}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
