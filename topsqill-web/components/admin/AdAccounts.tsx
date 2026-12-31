"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";

type Billing = "ok" | "none" | "empty" | "unknown" | null;
type Biz = {
  id: string; name: string; ownerName: string; house: boolean; accountId: string | null; status: string | null; error: string | null; billing: Billing; billingUrl: string | null;
  pageId: string | null; pageName: string | null; pageStatus: string | null; pageError: string | null; waiting: number; running: number;
};
type Acc = { accountId: string; name: string; billing: Billing; billingUrl?: string | null };
export type AdAccountsData = { main: (Acc & { active: boolean }) | null; problem: string | null; businesses: Biz[]; spares: Acc[]; unused: Acc[] };

const BILLING: Record<string, [string, string]> = { ok: ["✓ Payment ready", "#0E8F57"], none: ["Needs a payment method", "#C0392B"], empty: ["Out of money", "#C0392B"], unknown: ["Payment not checked yet", "var(--ink3)"] };
const PAGE: Record<string, string> = { ready: "✓ Approved", requested: "Waiting for its admin to approve", terms: "Needs Facebook's lead ads terms accepted", declined: "Not approved", problem: "Has a problem" };

/** Each business's own Meta ad account: made automatically; an admin only adds payment. */
export function AdAccounts({ initial }: { initial: AdAccountsData }) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState<{ kind: "account" | "page"; id: string; value: string } | null>(null);
  const [spare, setSpare] = useState("");

  async function post(key: string, path: string, body: unknown, done: string) {
    setBusy(key); setMsg(null);
    try { setD(await clientApi<AdAccountsData>(`/v1/admin/ad-accounts${path}`, { method: "POST", body: body ?? {} })); setForm(null); setSpare(""); setMsg({ ok: true, text: `✓ ${done}` }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(""); }
  }
  const pay = (b: Billing, url?: string | null) => {
    const [text, color] = BILLING[b ?? "unknown"];
    return <><b style={{ color }}>{text}</b>{url ? <> · <a href={url} target="_blank" rel="noopener noreferrer">{b === "none" ? "Add payment ↗" : b === "empty" ? "Add money ↗" : "Billing ↗"}</a></> : null}</>;
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      {d.problem ? <p className="error" role="alert">{d.problem}</p> : null}
      {msg ? <p className={`small ${msg.ok ? "" : "error"}`} role="status" style={{ margin: 0 }}>{msg.text}</p> : null}

      {d.main ? (
        <section className="card pad" style={{ borderLeft: `4px solid ${d.main.billing === "ok" ? "#12B76A" : "#C0392B"}` }}>
          <h2 style={{ fontSize: 17 }}>Topsqill&apos;s main ad account</h2>
          <p className="small" style={{ margin: "4px 0 0" }}>{d.main.name} · {d.main.accountId} · {pay(d.main.billing, d.main.billingUrl)}</p>
          <p className="small muted" style={{ margin: "4px 0 0" }}>Only for Topsqill&apos;s own businesses.</p>
        </section>
      ) : null}

      <section className="card pad">
        <div className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17 }}>Businesses</h2>
          <button className="btn btn-g sm" disabled={!!busy} onClick={() => post("refresh", "/refresh", {}, "Checked with Meta.")}>{busy === "refresh" ? "Checking…" : "Check with Meta now"}</button>
        </div>
        {d.businesses.length ? d.businesses.map((b) => (
          <div key={b.id} style={{ borderTop: "1px solid var(--line)", padding: "10px 0" }}>
            <div className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
              <span><b>{b.name}</b> <span className="small muted">{b.ownerName}{b.waiting ? ` · ${b.waiting} waiting` : ""}{b.running ? ` · ${b.running} running` : ""}</span></span>
              <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {!b.accountId ? <button className="btn btn-p sm" disabled={!!busy} onClick={() => { if (confirm(`Give ${b.name} its own Meta ad account?`)) void post(b.id, `/${b.id}`, {}, `${b.name} has its own ad account.`); }}>{busy === b.id ? "Setting up…" : "Give its own account"}</button> : null}
                {!b.accountId ? <button className="btn btn-g sm" disabled={!!busy} onClick={() => setForm({ kind: "account", id: b.id, value: "" })}>Use one I made</button> : null}
                <button className="btn btn-g sm" disabled={!!busy} onClick={() => setForm({ kind: "page", id: b.id, value: b.pageId ?? "" })}>{b.pageId ? "Change Page" : "Add Page"}</button>
              </span>
            </div>
            <div className="small" style={{ marginTop: 4 }}>
              Ad account: {b.accountId ? <>{b.accountId} · {pay(b.billing, b.billingUrl)}</> : b.house ? <span className="muted">uses Topsqill&apos;s main account</span> : b.status === "needs_account" ? <b style={{ color: "#C0392B" }}>needs one from you</b> : <span className="muted">set up automatically when it sends its next Facebook campaign</span>}
            </div>
            <div className="small">Ads show as: {b.pageId ? <><b>{b.pageName ?? b.pageId}</b> · {PAGE[b.pageStatus ?? ""] ?? b.pageStatus}</> : <span className="muted">Topsqill&apos;s Page</span>}</div>
            {b.error || b.pageError ? <p className="small error" style={{ margin: "4px 0 0" }}>{[b.error, b.pageError].filter(Boolean).join(" · ")}</p> : null}
            {form?.id === b.id ? (
              <form className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); const v = form.value.trim();
                if (form.kind === "page") void post(b.id, `/${b.id}/page`, { pageId: v }, "Asked for the Page. Its admin approves it in Facebook."); else void post(b.id, `/${b.id}`, { accountId: v }, "Ad account added."); }}>
                <input autoFocus required inputMode="numeric" aria-label={form.kind === "page" ? "Facebook Page ID" : "Ad account number"} placeholder={form.kind === "page" ? "Facebook Page ID (a number)" : "Ad account number"} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} style={{ flex: 1, minWidth: 200 }} />
                <button className="btn btn-p sm" disabled={!!busy}>{busy === b.id ? "…" : "Save"}</button>
                <button type="button" className="btn btn-g sm" onClick={() => setForm(null)}>Cancel</button>
                {form.kind === "page" ? <span className="small muted" style={{ width: "100%" }}>Only add a Page you&apos;ve confirmed belongs to this business. Members normally connect it themselves.</span> : null}
              </form>
            ) : null}
          </div>
        )) : <p className="small muted">No business has advertised yet.</p>}
      </section>

      <section className="card pad">
        <h2 style={{ fontSize: 17 }}>Spare accounts {d.spares.length ? `· ${d.spares.length} ready` : ""}</h2>
        <p className="small muted" style={{ margin: "4px 0 8px" }}>The next new business gets one of these by itself. Add payment to a few in advance and new businesses need nothing from you. Meta lets Topsqill create only about 5 accounts itself; make more in Meta Business settings → Accounts → Ad accounts, in rupees.</p>
        {d.spares.map((a) => <div key={a.accountId} className="small" style={{ borderTop: "1px solid var(--line)", padding: "8px 0" }}><b>{a.name || a.accountId}</b> · {a.accountId} · {pay(a.billing, a.billingUrl)}</div>)}
        {d.unused.map((a) => (
          <div key={a.accountId} className="spread small" style={{ borderTop: "1px solid var(--line)", padding: "8px 0", gap: 8, flexWrap: "wrap" }}>
            <span><b>{a.name || a.accountId}</b> · {a.accountId} · unused in your Meta business</span>
            <button className="btn btn-g sm" disabled={!!busy} onClick={() => post(a.accountId, "/spares", { accountId: a.accountId }, "Kept as a spare.")}>{busy === a.accountId ? "…" : "Keep as a spare"}</button>
          </div>
        ))}
        <form className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); void post("spare", "/spares", { accountId: spare.trim() }, "Kept as a spare."); }}>
          <input required inputMode="numeric" aria-label="Ad account number to keep as a spare" placeholder="Ad account number" value={spare} onChange={(e) => setSpare(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
          <button className="btn btn-g sm" disabled={!!busy}>{busy === "spare" ? "…" : "Add a spare"}</button>
        </form>
      </section>
    </div>
  );
}
