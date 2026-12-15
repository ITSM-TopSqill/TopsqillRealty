"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";

type S = {
  enabled: boolean; feePct: number; gstPct: number; minTopupInr: number; minCampaignInr: number;
  meta: { adAccountId: string; pageId: string; instagramUserId: string; housingCategory: boolean; apiVersion: string; radiusKm: number; webhookVerifyToken: string; crmDatasetId?: string; crmTestEventCode?: string; testLaunch?: boolean };
  google: { customerId: string; loginCustomerId: string; apiVersion: string; radiusKm: number };
  linkedin: { adAccountId: string; organizationId: string; apiVersion: string; currency: string; maxCpcInr: number; maxCpcCeilingInr?: number };
  razorpay: { keyId: string };
  business: { name: string; gstin: string; address: string; stateCode: string; sac: string; email: string; phone?: string; supportHours?: string; grievanceName?: string };
};
export type AdsAdmin = { settings: S; secrets: Record<string, { set: boolean; id: string }>;
  conversions?: { last30: Record<string, number>; lastError: string | null; lastSentAt: string | null } | null; health?: Health };
type Health = Record<string, { okAt?: string | null; errorAt?: string | null; error?: string | null }>;
type CheckItem = { key: string; group: string; label: string; state: "ok" | "warn" | "fail" | "off"; detail?: string; fix?: string; action?: "subscribe-page" };
type Check = { items: CheckItem[]; health?: Health };
const MARK = { ok: ["✓", "#12B76A"], warn: ["!", "#E08A00"], fail: ["✕", "#E5484D"], off: ["–", "var(--ink3)"] } as const;
const GROUP: Record<string, string> = { general: "", meta: "Facebook and Instagram", google: "Google Ads", linkedin: "LinkedIn", payments: "Payments" };
const when = (t?: string | null) => (t ? new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");

const SECRET_HELP: Record<string, string> = {
  "meta-ads-token": "Meta system user token: ads_management, leads_retrieval, pages_manage_ads, pages_read_engagement, pages_manage_metadata, pages_show_list, business_management",
  "google-ads-developer-token": "Google Ads API developer token (from the manager account's API Center)",
  "google-ads-oauth": 'JSON: {"client_id":"…","client_secret":"…","refresh_token":"…"}',
  "razorpay-key-secret": "Razorpay key secret (Settings → API keys)",
  "razorpay-webhook-secret": "The secret you type when adding the Razorpay webhook",
  "meta-capi-token": "Optional: the CRM dataset's Conversions API token (Events Manager → Settings). Without it the Meta system user token is used",
};

// Google is optional (Facebook/Instagram alone is enough) and the Conversions API key falls back to the Meta token.
const OPTIONAL_KEYS = new Set(["meta-capi-token", "google-ads-developer-token", "google-ads-oauth"]);

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="small" style={{ display: "grid", gap: 3 }}><b>{label}</b>{children}{hint ? <span className="muted">{hint}</span> : null}</label>;
}

export function AdsSettingsForm({ initial, apiBase }: { initial: AdsAdmin; apiBase: string }) {
  const [s, setS] = useState<S>(initial.settings);
  const [secrets, setSecrets] = useState(initial.secrets);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const set = <K extends keyof S>(k: K, v: S[K]) => setS((x) => ({ ...x, [k]: v }));
  const sub = <K extends "meta" | "google" | "linkedin" | "razorpay" | "business">(k: K, f: keyof S[K], v: unknown) => setS((x) => ({ ...x, [k]: { ...x[k], [f]: v } }));
  const num = (v: string) => Number(v) || 0;

  async function save() {
    setBusy("save"); setMsg("");
    try { const r = await clientApi<AdsAdmin>("/v1/admin/ads/settings", { method: "POST", body: s }); setS(r.settings); setSecrets(r.secrets); setMsg("✓ Saved"); }
    catch (e) { setMsg((e as Error).message); }
    finally { setBusy(null); }
  }
  async function runCheck(path = "check") {
    setBusy(path);
    try { setCheck(await clientApi<Check>(`/v1/admin/ads/${path}`, { method: "POST" })); } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(null); }
  }
  const health = check?.health ?? initial.health ?? {};

  const box = { border: "1.5px solid var(--line)", borderRadius: 14, padding: 14, display: "grid", gap: 10 } as const;
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 } as const;
  return (
    <section className="card pad" style={{ display: "grid", gap: 14, marginBottom: 16 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
        <label className="row" style={{ gap: 8, fontWeight: 800 }}>
          <input type="checkbox" checked={s.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Members can run ads
        </label>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-g sm" onClick={() => runCheck()} disabled={!!busy}>{busy === "check" ? "Checking…" : "Check connections"}</button>
          <button className="btn btn-p sm" onClick={save} disabled={!!busy}>{busy === "save" ? "Saving…" : "Save"}</button>
        </div>
      </div>
      {msg ? <p className="small" role="status" style={{ margin: 0 }}>{msg}</p> : null}
      {Object.entries(health).some(([, h]) => h?.error) ? (
        <div className="small" role="alert" style={{ background: "color-mix(in srgb,#E5484D 10%,transparent)", borderRadius: 10, padding: "8px 10px" }}>
          {Object.entries(health).filter(([, h]) => h?.error).map(([p, h]) => (
            <div key={p}><b>{p === "meta" ? "Facebook/Instagram" : "Google Ads"} sync is failing</b> since {when(h.errorAt)}{h.okAt ? ` (last worked ${when(h.okAt)})` : ""}: {h.error}</div>
          ))}
        </div>
      ) : null}
      {check ? (
        <div className="small" style={{ background: "var(--soft)", borderRadius: 12, padding: "10px 12px", display: "grid", gap: 4 }}>
          <b>Go-live checklist</b>
          {check.items.map((i, n) => (
            <div key={i.key}>
              {i.group !== check.items[n - 1]?.group && GROUP[i.group] ? <div style={{ fontWeight: 800, marginTop: 8, color: "var(--ink2)" }}>{GROUP[i.group]}</div> : null}
              <div className="row" style={{ gap: 8, alignItems: "flex-start", padding: "3px 0" }}>
                <b aria-label={i.state} style={{ color: MARK[i.state][1], width: 14, textAlign: "center", flex: "none" }}>{MARK[i.state][0]}</b>
                <div style={{ flex: 1 }}>
                  <b>{i.label}</b>{i.detail ? <span className="muted"> · {i.detail}</span> : null}
                  {i.fix && i.state !== "ok" ? <div>→ {i.fix}</div> : null}
                </div>
                {i.action === "subscribe-page" ? (
                  <button className="btn btn-o sm" disabled={!!busy} onClick={() => runCheck("meta/subscribe-page")}>{busy === "meta/subscribe-page" ? "Subscribing…" : "Subscribe the Page"}</button>
                ) : null}
              </div>
            </div>
          ))}
          {health.meta?.okAt || health.google?.okAt ? (
            <div className="muted" style={{ marginTop: 6 }}>Last good sync: {[health.meta?.okAt && `Facebook/Instagram ${when(health.meta.okAt)}`, health.google?.okAt && `Google ${when(health.google.okAt)}`].filter(Boolean).join(" · ")}</div>
          ) : null}
        </div>
      ) : null}

      <div style={box}>
        <b>Money</b>
        <div style={grid}>
          <Field label="Topsqill fee on ad spend (%)" hint="Added on top of what the ads spend. 0 = no fee."><input type="number" min={0} max={50} step={0.5} value={s.feePct} onChange={(e) => set("feePct", num(e.target.value))} /></Field>
          <Field label="GST on top-ups (%)"><input type="number" min={0} max={28} value={s.gstPct} onChange={(e) => set("gstPct", num(e.target.value))} /></Field>
          <Field label="Smallest top-up (₹)"><input type="number" min={100} value={s.minTopupInr} onChange={(e) => set("minTopupInr", num(e.target.value))} /></Field>
          <Field label="Smallest campaign (₹)"><input type="number" min={500} value={s.minCampaignInr} onChange={(e) => set("minCampaignInr", num(e.target.value))} /></Field>
          <Field label="Razorpay key id" hint="Starts rzp_live_ (or rzp_test_ for testing)"><input value={s.razorpay.keyId} onChange={(e) => sub("razorpay", "keyId", e.target.value.trim())} /></Field>
        </div>
      </div>

      <div style={box}>
        <b>Meta (Facebook and Instagram)</b>
        <div style={grid}>
          <Field label="Ad account id" hint="Business settings → Ad accounts"><input value={s.meta.adAccountId} onChange={(e) => sub("meta", "adAccountId", e.target.value)} placeholder="act_…" /></Field>
          <Field label="Facebook Page id" hint="Topsqill's Page: ads and lead forms run from it"><input value={s.meta.pageId} onChange={(e) => sub("meta", "pageId", e.target.value)} /></Field>
          <Field label="Instagram account id" hint="Optional: show ads as Topsqill's Instagram"><input value={s.meta.instagramUserId} onChange={(e) => sub("meta", "instagramUserId", e.target.value)} /></Field>
          <Field label="Area around the property (km)"><input type="number" min={1} max={80} value={s.meta.radiusKm} onChange={(e) => sub("meta", "radiusKm", num(e.target.value))} /></Field>
          <Field label="API version"><input value={s.meta.apiVersion} onChange={(e) => sub("meta", "apiVersion", e.target.value.trim())} /></Field>
          <Field label="Webhook verify word" hint="Any word; type the same in Meta's webhook setup"><input value={s.meta.webhookVerifyToken} onChange={(e) => sub("meta", "webhookVerifyToken", e.target.value.trim())} /></Field>
        </div>
        <label className="row small" style={{ gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={s.meta.housingCategory} onChange={(e) => sub("meta", "housingCategory", e.target.checked)} style={{ marginTop: 3 }} />
          <span>Declare Meta&apos;s <b>Housing</b> special ad category. Meta requires it in some countries; with it, ads can&apos;t target by age and need an area of at least 25 km. Turn it on if Meta rejects ads for not declaring it.</span>
        </label>
        <label className="row small" style={{ gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={!!s.meta.testLaunch} onChange={(e) => sub("meta", "testLaunch", e.target.checked)} style={{ marginTop: 3 }} />
          <span><b>Test launches</b>: approved campaigns are built on Meta (so Meta checks them) but left paused. Nothing is shown and nothing is spent. Turn off before real campaigns.</span>
        </label>
        <p className="small muted" style={{ margin: 0 }}>Leads webhook (Meta app → Webhooks → Page → <b>leadgen</b>): <code>{apiBase}/v1/ads/meta/webhook</code></p>
      </div>

      <div style={box}>
        <b>Lead quality feedback to Meta (Conversion Leads)</b>
        <p className="small muted" style={{ margin: 0 }}>
          When a member moves a lead from a Facebook/Instagram form to Contacted, Site visit, Negotiation or Booked, Topsqill tells Meta (hashed contact details and Meta&apos;s own lead id only).
          Meta then learns which people become real buyers. Set up once: Events Manager → Connect data sources → <b>CRM</b> → Manual code, share the dataset with Topsqill&apos;s ad account,
          and after the first events arrive (about a day) pick the sales stages and the stage to optimise for. Empty = off.
        </p>
        <div style={grid}>
          <Field label="CRM dataset id" hint="Events Manager → the CRM dataset → Settings"><input value={s.meta.crmDatasetId ?? ""} onChange={(e) => sub("meta", "crmDatasetId", e.target.value)} /></Field>
          <Field label="Test event code" hint="Only while testing (Events Manager → Test events). Clear it to go live."><input value={s.meta.crmTestEventCode ?? ""} onChange={(e) => sub("meta", "crmTestEventCode", e.target.value.trim())} placeholder="TEST…" /></Field>
        </div>
        {initial.conversions ? (
          <p className="small" style={{ margin: 0 }}>
            Last 30 days: <b>{initial.conversions.last30.sent ?? 0}</b> sent · {initial.conversions.last30.pending ?? 0} waiting · {initial.conversions.last30.failed ?? 0} failed · {initial.conversions.last30.skipped ?? 0} too old
            {initial.conversions.lastSentAt ? <span className="muted"> · last sent {new Date(initial.conversions.lastSentAt).toLocaleString("en-IN")}</span> : null}
            {initial.conversions.lastError ? <span className="error"> · last error: {initial.conversions.lastError}</span> : null}
          </p>
        ) : null}
      </div>

      <div style={box}>
        <b>Google Ads (Search and YouTube)</b>
        <div style={grid}>
          <Field label="Customer id" hint="The account the ads run in, e.g. 123-456-7890"><input value={s.google.customerId} onChange={(e) => sub("google", "customerId", e.target.value)} /></Field>
          <Field label="Manager (MCC) id" hint="Only if you sign in through a manager account"><input value={s.google.loginCustomerId} onChange={(e) => sub("google", "loginCustomerId", e.target.value)} /></Field>
          <Field label="Area around the property (km)"><input type="number" min={1} max={80} value={s.google.radiusKm} onChange={(e) => sub("google", "radiusKm", num(e.target.value))} /></Field>
          <Field label="API version"><input value={s.google.apiVersion} onChange={(e) => sub("google", "apiVersion", e.target.value.trim())} /></Field>
        </div>
      </div>

      <div style={box}>
        <b>LinkedIn ads</b>
        <p className="small muted" style={{ margin: "4px 0 8px" }}>Needs LinkedIn&apos;s approval of Topsqill&apos;s app for the Advertising API. The sign-in goes in the <code>linkedin-ads-oauth</code> secret as {"{"}&quot;client_id&quot;, &quot;client_secret&quot;, &quot;refresh_token&quot;{"}"}.</p>
        <div style={grid}>
          <Field label="Ad account id" hint="Campaign Manager → the account's number"><input value={s.linkedin.adAccountId} onChange={(e) => sub("linkedin", "adAccountId", e.target.value)} /></Field>
          <Field label="LinkedIn page (organization) id" hint="The ads post as this page: the number in its admin link"><input value={s.linkedin.organizationId} onChange={(e) => sub("linkedin", "organizationId", e.target.value)} /></Field>
          <Field label="Account currency" hint="Must match the ad account"><input value={s.linkedin.currency} maxLength={3} onChange={(e) => sub("linkedin", "currency", e.target.value.toUpperCase())} /></Field>
          <Field label="Most paid per click (₹)" hint="LinkedIn clicks often cost ₹100–300"><input type="number" min={20} max={5000} value={s.linkedin.maxCpcInr} onChange={(e) => sub("linkedin", "maxCpcInr", num(e.target.value))} /></Field>
          <Field label="AI may raise it up to (₹)" hint="When a campaign under-spends, AI optimisation raises the bid ~20% at a time, never above this"><input type="number" min={20} max={5000} value={s.linkedin.maxCpcCeilingInr ?? 400} onChange={(e) => sub("linkedin", "maxCpcCeilingInr", num(e.target.value))} /></Field>
          <Field label="API version" hint="YYYYMM"><input value={s.linkedin.apiVersion} onChange={(e) => sub("linkedin", "apiVersion", e.target.value.trim())} /></Field>
        </div>
      </div>

      <div style={box}>
        <b>Invoice details (shown on members&apos; GST invoices)</b>
        <div style={grid}>
          <Field label="Business name"><input value={s.business.name} onChange={(e) => sub("business", "name", e.target.value)} /></Field>
          <Field label="GSTIN"><input value={s.business.gstin} onChange={(e) => sub("business", "gstin", e.target.value.toUpperCase())} /></Field>
          <Field label="State code" hint="First 2 digits of the GSTIN, e.g. 09 for Uttar Pradesh"><input value={s.business.stateCode} maxLength={2} onChange={(e) => sub("business", "stateCode", e.target.value)} /></Field>
          <Field label="SAC code" hint="Ask your CA which code applies"><input value={s.business.sac} onChange={(e) => sub("business", "sac", e.target.value)} /></Field>
          <Field label="Billing and support email" hint="Shown on invoices and the Contact, Refund pages"><input value={s.business.email} onChange={(e) => sub("business", "email", e.target.value)} /></Field>
          <Field label="Support phone / WhatsApp" hint="Shown on the Contact page"><input value={s.business.phone ?? ""} onChange={(e) => sub("business", "phone", e.target.value)} /></Field>
          <Field label="Support hours"><input value={s.business.supportHours ?? ""} onChange={(e) => sub("business", "supportHours", e.target.value)} /></Field>
          <Field label="Grievance officer name" hint="Indian IT Rules: named on the Contact page"><input value={s.business.grievanceName ?? ""} onChange={(e) => sub("business", "grievanceName", e.target.value)} /></Field>
        </div>
        <Field label="Registered address"><textarea rows={2} value={s.business.address} onChange={(e) => sub("business", "address", e.target.value)} /></Field>
      </div>

      <div style={box}>
        <b>Keys and tokens (set on the server)</b>
        <ul className="small" style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 4 }}>
          {Object.entries(secrets).map(([k, v]) => (
            <li key={k}><b style={{ color: v.set ? "#12B76A" : OPTIONAL_KEYS.has(k) ? "var(--ink3)" : "#E5484D" }}>{v.set ? "✓ Set" : OPTIONAL_KEYS.has(k) ? "– Not set (optional)" : "✕ Missing"}</b> <code>{v.id}</code> <span className="muted">· {SECRET_HELP[k]}</span></li>
          ))}
        </ul>
        <p className="small muted" style={{ margin: 0 }}>Razorpay webhook (Dashboard → Webhooks, events <b>payment.captured</b>, <b>payment.failed</b>, <b>order.paid</b>): <code>{apiBase}/v1/payments/razorpay/webhook</code></p>
      </div>
    </section>
  );
}
