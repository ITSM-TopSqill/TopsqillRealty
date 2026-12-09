"use client";
import { useState } from "react";
import { clientApi } from "@/lib/api";

type Row = { label: string; chose: string; meta: string; ok: boolean | null };

/**
 * Reads the running campaign back from Meta and shows each chosen setting beside what Meta actually
 * has: ✓ when it matches, ✗ when Meta has something else. Proof without opening Ads Manager.
 */
export function MetaCheck({ campaignId }: { campaignId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function check() {
    setBusy(true); setErr(null);
    try {
      const r = await clientApi<{ rows: Row[]; checkedAt: string }>(`/v1/campaigns/${campaignId}/meta-check`);
      setRows(r.rows); setAt(r.checkedAt);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const [fixMsg, setFixMsg] = useState<string | null>(null);
  async function putBack() {
    setBusy(true); setErr(null); setFixMsg(null);
    try {
      const r = await clientApi<{ note: string }>(`/v1/campaigns/${campaignId}/meta-restore`, { method: "POST" });
      setFixMsg(r.note);
      setBusy(false);
      await check();
      return;
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const wrong = rows?.filter((r) => r.ok === false).length ?? 0;
  const fixable = rows?.some((r) => r.ok === false && /^(Budget|Total budget|Ends)/.test(r.label)) ?? false;
  const right = rows?.filter((r) => r.ok === true).length ?? 0;
  return (
    <section className="card" style={{ padding: 18 }} aria-labelledby="meta-check-h">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div>
          <h2 id="meta-check-h" style={{ fontSize: 16, margin: 0 }}>Check on Meta</h2>
          <p className="muted small" style={{ margin: "4px 0 0" }}>Reads the ads back from Facebook and Instagram and sets each of your settings beside what Meta actually has.</p>
        </div>
        <button type="button" className="btn btn-o sm" onClick={check} disabled={busy}>{busy ? "Checking…" : rows ? "↻ Check again" : "Check on Meta"}</button>
      </div>
      {fixable ? (
        <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
          <button type="button" className="btn btn-p sm" onClick={putBack} disabled={busy}>{busy ? "Working…" : "Put back what was approved"}</button>
          <span className="muted small">Sets the budget and end date on Meta back to what you approved.</span>
        </div>
      ) : null}
      {fixMsg ? <p className="small" style={{ marginTop: 8, color: "#067647" }}>✓ {fixMsg}</p> : null}
      {err ? <p className="small" role="alert" style={{ color: "var(--danger, #b42318)", marginTop: 10 }}>{err}</p> : null}
      {rows ? (
        <>
          <p className="small" style={{ marginTop: 12, fontWeight: 700 }}>
            {wrong ? `✗ ${wrong} setting${wrong > 1 ? "s" : ""} on Meta differ${wrong > 1 ? "" : "s"} from what was chosen` : `✓ All ${right} settings match on Meta`}
            <span className="muted" style={{ fontWeight: 400 }}> · checked {at ? new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : ""}</span>
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="small" style={{ width: "100%", borderCollapse: "collapse", marginTop: 6 }}>
              <thead>
                <tr style={{ textAlign: "left" }}>
                  <th style={{ padding: "6px 8px" }} scope="col"><span className="sr-only">Match</span></th>
                  <th style={{ padding: "6px 8px" }} scope="col">Setting</th>
                  <th style={{ padding: "6px 8px" }} scope="col">You chose</th>
                  <th style={{ padding: "6px 8px" }} scope="col">On Meta</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} style={{ borderTop: "1px solid var(--line, #e7e5ef)", background: r.ok === false ? "rgba(180,35,24,.06)" : undefined }}>
                    <td style={{ padding: "6px 8px", fontWeight: 800, color: r.ok === false ? "#b42318" : r.ok ? "#067647" : "inherit" }}
                      aria-label={r.ok === false ? "Differs" : r.ok ? "Matches" : "For information"}>{r.ok === false ? "✗" : r.ok ? "✓" : "·"}</td>
                    <td style={{ padding: "6px 8px", fontWeight: 600 }}>{r.label}</td>
                    <td style={{ padding: "6px 8px" }}>{r.chose}</td>
                    <td style={{ padding: "6px 8px" }}>{r.meta}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
