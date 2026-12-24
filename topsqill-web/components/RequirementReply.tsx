"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";

/** "I can help": opens a chat with whoever posted the requirement. */
export function RequirementReply({ id }: { id: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    setBusy(true); setErr("");
    try {
      const r = await clientApi<{ conversationId: string }>(`/v1/business/requirements/${id}/respond`, { method: "POST", body: { note: note.trim() || undefined } });
      router.push(`/messages?c=${r.conversationId}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <div className="card pad" style={{ marginTop: 14 }}>
      <div className="field">
        <label htmlFor="req-reply">Can you help? Send them a message</label>
        <textarea id="req-reply" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you offer, price and when you're available (optional)" />
      </div>
      {err ? <p className="error small" style={{ marginTop: 8 }}>{err}</p> : null}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
        <button type="button" className="btn btn-ai sm" disabled={busy} onClick={send}>{busy ? "Sending…" : "I can help →"}</button>
      </div>
    </div>
  );
}
