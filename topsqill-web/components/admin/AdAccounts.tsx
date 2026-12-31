"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";

type Billing = "ok" | "none" | "empty" | "unknown" | null;
type Biz = {
  id: string; name: string; ownerName: string; house: boolean; accountId: string | null; status: string | null; error: string | null; billing: Billing; billingUrl: string | null;
  pageId: string | null; pageName: string | null; pageStatus: string | null; pageError: string | null; waiting: number; running: number;
  googleId: string | null; googleStatus: string | null; googleError: string | null; googleBilling: Billing; wantsGoogle: boolean; wantsMeta: boolean;
};
type Acc = { accountId: string; name: string; billing: Billing; billingUrl?: string | null };
type Platform = "meta" | "google";
type GoogleSide = { main: (Acc & { active: boolean }) | null; problem: string | null; spares: Acc[]; unused: Acc[]; manageUrl: string };
export type AdAccountsData = { main: (Acc & { active: boolean }) | null; problem: string | null; businesses: Biz[]; spares: Acc[]; unused: Acc[]; google?: GoogleSide };

const BILLING: Record<string, [string, string]> = { ok: ["✓ Payment ready", "#0E8F57"], none: ["Needs a payment method", "#C0392B"], empty: ["Out of money", "#C0392B"], unknown: ["Payment not checked yet", "var(--ink3)"] };
const PAGE: Record<string, string> = { ready: "✓ Approved", requested: "Waiting for its admin to approve", terms: "Needs Facebook's lead ads terms accepted", declined: "Not approved", problem: "Has a problem" };

const PLATFORMS: [Platform, string][] = [["meta", "Facebook + Instagram"], ["google", "Google + YouTube"]];
const LINK = { background: "none", border: 0, padding: 0, font: "inherit", color: "var(--brand)", textDecoration: "underline", cursor: "pointer" } as const;
const dashed = (id: string) => id.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");

/** Each business's own Meta and Google ad accounts: made automatically; an admin only adds payment. */
export function AdAccounts({ initial }: { initial: AdAccountsData }) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState<{ kind: Platform | "page"; id: string; value: string } | null>(null);
  const [spare, setSpare] = useState<Record<Platform, string>>({ meta: "", google: "" });

  async function post(key: string, path: string, body: unknown, done: string) {
    setBusy(key); setMsg(null);
    try { setD(await clientApi<AdAccountsData>(`/v1/admin/ad-accounts${path}`, { method: "POST", body: body ?? {} })); setForm(null); setSpare({ meta: "", google: "" }); setMsg({ ok: true, text: `✓ ${done}` }); }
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

      <section className="card pad" style={{ borderLeft: `4px solid ${d.main?.billing === "ok" && d.google?.main?.billing === "ok" ? "#12B76A" : "#C0392B"}` }}>
        <h2 style={{ fontSize: 17 }}>Topsqill&apos;s main ad accounts</h2>
        {d.main ? <p className="small" style={{ margin: "4px 0 0" }}><b>Facebook + Instagram:</b> {d.main.accountId} · {pay(d.main.billing, d.main.billingUrl)}</p> : null}
        {d.google?.main ? <p className="small" style={{ margin: "4px 0 0" }}><b>Google + YouTube:</b> {dashed(d.google.main.accountId)} · {pay(d.google.main.billing, d.google.main.billingUrl)}</p>
          : d.google?.problem ? <p className="small error" style={{ margin: "4px 0 0" }}>Google + YouTube: {d.google.problem}</p> : null}
        <p className="small muted" style={{ margin: "4px 0 0" }}>Only for Topsqill&apos;s own businesses.</p>
      </section>

      <section className="card pad">
        <div className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17 }}>Businesses</h2>
          <button className="btn btn-g sm" disabled={!!busy} onClick={() => post("refresh", "/refresh", {}, "Checked.")}>{busy === "refresh" ? "Checking…" : "Check payments now"}</button>
        </div>
        {d.businesses.length ? d.businesses.map((b) => (
          <div key={b.id} style={{ borderTop: "1px solid var(--line)", padding: "10px 0" }}>
            <div className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
              <span><b>{b.name}</b> <span className="small muted">{b.ownerName}{b.waiting ? ` · ${b.waiting} waiting` : ""}{b.running ? ` · ${b.running} running` : ""}</span></span>
            </div>
            {PLATFORMS.map(([p, label]) => {
              const id = p === "meta" ? b.accountId : b.googleId, status = p === "meta" ? b.status : b.googleStatus, err = p === "meta" ? b.error : b.googleError;
              return (
                <div key={p} className="small" style={{ marginTop: 6 }}>
                  <b>{label}:</b>{" "}
                  {id ? <>{p === "google" ? dashed(id) : id} · {p === "meta" ? pay(b.billing, b.billingUrl) : pay(b.googleBilling, d.google?.manageUrl)}</>
                    : status === "needs_account" ? <b style={{ color: "#C0392B" }}>needs an account from you</b>
                    : b.house ? <span className="muted">uses Topsqill&apos;s main account</span>
                    : <span className="muted">{(p === "meta" ? b.wantsMeta : b.wantsGoogle) ? "not set up yet" : "not needed yet"}</span>}
                  {!id ? <>
                    {" "}· <button type="button" style={LINK} disabled={!!busy} onClick={() => { if (confirm(`Give ${b.name} its own ${p === "meta" ? "Meta" : "Google"} ad account?`)) void post(b.id + p, `/${b.id}`, { platform: p }, `${b.name} has its own account.`); }}>{busy === b.id + p ? "Setting up…" : "Set up its own"}</button>
                    {" "}· <button type="button" style={LINK} disabled={!!busy} onClick={() => setForm({ kind: p, id: b.id, value: "" })}>Enter an account number</button>
                  </> : null}
                  {err ? <p className="small error" style={{ margin: "2px 0 0" }}>{err}</p> : null}
                </div>
              );
            })}
            <div className="small" style={{ marginTop: 6 }}><b>Facebook ads show as:</b> {b.pageId ? <><b>{b.pageName ?? b.pageId}</b> · {PAGE[b.pageStatus ?? ""] ?? b.pageStatus}</> : <span className="muted">Topsqill&apos;s Page</span>}
              {" "}· <button type="button" style={LINK} disabled={!!busy} onClick={() => setForm({ kind: "page", id: b.id, value: b.pageId ?? "" })}>{b.pageId ? "Change Page" : "Add their Page"}</button></div>
            {b.pageError ? <p className="small error" style={{ margin: "2px 0 0" }}>{b.pageError}</p> : null}
            {form?.id === b.id ? (
              <form className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); const v = form.value.trim();
                if (form.kind === "page") void post(b.id, `/${b.id}/page`, { pageId: v }, "Asked for the Page. Its admin approves it in Facebook."); else void post(b.id, `/${b.id}`, { accountId: v, platform: form.kind }, "Ad account added."); }}>
                <input autoFocus required inputMode="numeric" aria-label={form.kind === "page" ? "Facebook Page ID" : form.kind === "google" ? "Google customer ID" : "Meta ad account number"} placeholder={form.kind === "page" ? "Facebook Page ID (a number)" : form.kind === "google" ? "Google customer ID, like 123-456-7890" : "Meta ad account number"} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} style={{ flex: 1, minWidth: 200 }} />
                <button className="btn btn-p sm" disabled={!!busy}>{busy === b.id ? "…" : "Save"}</button>
                <button type="button" className="btn btn-g sm" onClick={() => setForm(null)}>Cancel</button>
                {form.kind === "page" ? <span className="small muted" style={{ width: "100%" }}>Only add a Page you&apos;ve confirmed belongs to this business. Members normally connect it themselves.</span> : null}
              </form>
            ) : null}
          </div>
        )) : <p className="small muted">No business has advertised yet.</p>}
      </section>

      <section className="card pad">
        <h2 style={{ fontSize: 17 }}>Spare accounts</h2>
        <p className="small muted" style={{ margin: "4px 0 0" }}>The next new business gets one of these by itself. Add payment to a few in advance and new businesses need nothing from you.</p>
        {PLATFORMS.map(([p, label]) => {
          const side = p === "meta" ? d : d.google;
          if (!side) return null;
          return (
            <div key={p} style={{ marginTop: 14 }}>
              <h3 style={{ fontSize: 15 }}>{label} · {side.spares.filter((a) => a.billing === "ok").length} ready</h3>
              <p className="small muted" style={{ margin: "2px 0 6px" }}>{p === "meta" ? "Meta lets Topsqill create only about 5 accounts itself. Make more in Meta Business settings → Accounts → Ad accounts, in rupees."
                : <>Make them in your <a href={d.google!.manageUrl} target="_blank" rel="noopener noreferrer">Google Ads manager account ↗</a>: Accounts → + → Create new account, in rupees. To add payment, open the account there, then Billing. Topsqill can create them itself once Google allows it: that needs Basic access and over US$1,000 spent on Google ads.</>}</p>
              {side.spares.map((a) => <div key={a.accountId} className="small" style={{ borderTop: "1px solid var(--line)", padding: "8px 0" }}><b>{a.name || a.accountId}</b> · {p === "google" ? dashed(a.accountId) : a.accountId} · {pay(a.billing, a.billingUrl)}</div>)}
              {side.unused.map((a) => (
                <div key={a.accountId} className="spread small" style={{ borderTop: "1px solid var(--line)", padding: "8px 0", gap: 8, flexWrap: "wrap" }}>
                  <span><b>{a.name || a.accountId}</b> · {p === "google" ? dashed(a.accountId) : a.accountId} · not used yet</span>
                  <button className="btn btn-g sm" disabled={!!busy} onClick={() => post(a.accountId, "/spares", { accountId: a.accountId, platform: p }, "Kept as a spare.")}>{busy === a.accountId ? "…" : "Keep as a spare"}</button>
                </div>
              ))}
              <form className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); void post(`spare-${p}`, "/spares", { accountId: spare[p].trim(), platform: p }, "Kept as a spare."); }}>
                <input required inputMode="numeric" aria-label={`${label} account number to keep as a spare`} placeholder={p === "google" ? "Google customer ID, like 123-456-7890" : "Meta ad account number"} value={spare[p]} onChange={(e) => setSpare({ ...spare, [p]: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
                <button className="btn btn-g sm" disabled={!!busy}>{busy === `spare-${p}` ? "…" : "Add a spare"}</button>
              </form>
            </div>
          );
        })}
      </section>
    </div>
  );
}
