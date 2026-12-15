"use client";

import { useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

/** Ask a business about itself or one of its listings - it lands as a lead on that business's own board. */
export function SendEnquiry({ businessId, businessName, signedIn, listings = [], listingId: fixedListing, returnTo, campaignId, adSource }: {
  businessId: string; businessName: string; signedIn: boolean; listings?: { id: string; name: string }[];
  /** Asking about this one listing (its own page): no "About" picker. */
  listingId?: string;
  /** Where sign-in should come back to. */
  returnTo?: string;
  /** The ad the buyer arrived from (?ad= on the link), so the lead counts toward that campaign. */
  campaignId?: string;
  /** Which platform's ad brought them (utm_source). */
  adSource?: string;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [phone, setPhone] = useState("");
  const [listingId, setListingId] = useState(fixedListing ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  if (!signedIn) {
    return <Link href={`/signin?next=${encodeURIComponent(returnTo ?? `/business/${businessId}`)}`} className="btn btn-ai">Sign in to send an enquiry</Link>;
  }
  if (sent) {
    return <p className="small" role="status" style={{ fontWeight: 700, color: "#0E8F5B" }}>✓ Enquiry sent. {businessName} will get back to you.</p>;
  }
  if (!open) return <button type="button" className="btn btn-ai" onClick={() => setOpen(true)}>✉️ Send enquiry</button>;

  async function send() {
    if (!message.trim()) { setError("Write a short message."); return; }
    setBusy(true); setError("");
    try {
      await clientApi(`/v1/business/${businessId}/enquiry`, {
        method: "POST", body: { message: message.trim(), phone: phone.trim() || undefined, businessListingId: listingId || undefined, campaignId: campaignId || undefined, adSource: adSource || undefined },
      });
      setSent(true);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="card pad col" style={{ gap: 10, maxWidth: 520 }}>
      <b>Send an enquiry to {businessName}</b>
      {listings.length && !fixedListing ? (
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="enq-listing">About</label>
          <select id="enq-listing" value={listingId} onChange={(e) => setListingId(e.target.value)}>
            <option value="">The business in general</option>
            {listings.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
      ) : null}
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="enq-msg">Message</label>
        <textarea id="enq-msg" rows={3} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)}
          placeholder="What do you need, how many, and by when?" />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="enq-phone">Phone (optional - uses your account's if left blank)</label>
        <input id="enq-phone" type="tel" inputMode="numeric" maxLength={16} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      {error ? <p className="error small" role="alert">{error}</p> : null}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn btn-ai" disabled={busy} onClick={send}>{busy ? "Sending…" : "Send enquiry"}</button>
        <button type="button" className="btn btn-o" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
