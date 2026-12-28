"use client";

import { useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

export type AdForm = {
  introTitle: string | null; introText: string | null; thanksTitle: string | null; thanksBody: string | null;
  fields: { key: string; label: string; options?: string[] }[];
};

/** The campaign's enquiry form for someone who clicked an ad; no account needed. */
export function AdEnquiryForm({ campaignId, adSource, form: spec }: { campaignId: string; adSource?: string; form?: AdForm }) {
  const [form, setForm] = useState({ name: "", phone: "", email: "", message: "", website: "" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (sent) return (
    <section className="card pad" role="status">
      <p style={{ margin: 0, fontWeight: 700, color: "#0E8F5B" }}>✓ {spec?.thanksTitle || "Sent. We will call you soon."}</p>
      {spec?.thanksBody ? <p style={{ margin: "6px 0 0" }}>{spec.thanksBody}</p> : null}
    </section>
  );

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) { setError("Enter your name."); return; }
    if (form.phone.replace(/\D/g, "").length < 10) { setError("Enter your 10 digit mobile number."); return; }
    setBusy(true); setError("");
    try {
      await clientApi(`/v1/ads/landing/${campaignId}/enquiry`, { method: "POST", body: { ...form, email: form.email.trim() || undefined, message: form.message.trim() || undefined, answers: Object.keys(answers).length ? answers : undefined, adSource } });
      setSent(true);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="card pad col" style={{ gap: 10 }} onSubmit={send}>
      <b>{spec?.introTitle || "Get a call back"}</b>
      {spec?.introText ? <p className="small" style={{ margin: 0 }}>{spec.introText}</p> : null}
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="ad-name">Your name</label>
        <input id="ad-name" autoComplete="name" maxLength={80} value={form.name} onChange={set("name")} />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="ad-phone">Mobile number</label>
        <input id="ad-phone" type="tel" autoComplete="tel" maxLength={16} value={form.phone} onChange={set("phone")} />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="ad-email">Email (optional)</label>
        <input id="ad-email" type="email" autoComplete="email" maxLength={160} value={form.email} onChange={set("email")} />
      </div>
      {(spec?.fields ?? []).map((q) => {
        const up = (e: { target: { value: string } }) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }));
        return (
          <div className="field" style={{ margin: 0 }} key={q.key}>
            <label htmlFor={`ad-${q.key}`}>{q.label}</label>
            {q.options ? (
              <select id={`ad-${q.key}`} value={answers[q.key] ?? ""} onChange={up}>
                <option value="">Choose one</option>
                {q.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : <input id={`ad-${q.key}`} maxLength={120} value={answers[q.key] ?? ""} onChange={up} />}
          </div>
        );
      })}
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="ad-msg">Message (optional)</label>
        <textarea id="ad-msg" rows={3} maxLength={500} value={form.message} onChange={set("message")} />
      </div>
      {/* Hidden from people; bots fill it in. */}
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={form.website} onChange={set("website")} style={{ position: "absolute", left: -9999 }} />
      {error ? <p className="error small" role="alert">{error}</p> : null}
      <button type="submit" className="btn btn-ai" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
      <p className="small muted" style={{ margin: 0 }}>Your details go to this advertiser so they can contact you. <Link href="/privacy">Privacy policy</Link></p>
    </form>
  );
}
