"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";

type Code = { number: string; message: string; url: string; minutes: number };

/** Adds the member's WhatsApp number to their account: they send a one-time code from that phone. */
export function LinkWhatsApp() {
  const router = useRouter();
  const [code, setCode] = useState<Code | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => {
      clientApi<{ myPhone: string | null }>("/v1/whatsapp/inbox").then((i) => { if (i.myPhone) { setCode(null); router.refresh(); } }).catch(() => {});
    }, 4000);
    return () => clearInterval(t);
  }, [code, router]);

  async function start() {
    setBusy(true); setError("");
    try { setCode(await clientApi<Code>("/v1/whatsapp/link", { method: "POST" })); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  if (!code) {
    return (
      <div>
        <button type="button" className="btn btn-o sm" disabled={busy} onClick={start}>Link WhatsApp</button>
        {error ? <p className="small error" style={{ margin: "6px 0 0" }}>{error}</p> : null}
      </div>
    );
  }
  return (
    <div style={{ flex: "1 0 100%" }}>
      <p className="small" style={{ margin: "0 0 8px" }}>
        From the phone you want to link, send <b>{code.message}</b> to <b>{code.number}</b> on WhatsApp. The code works for {code.minutes} minutes. You&apos;ll then also be able to sign in with that number.
      </p>
      <a className="btn btn-p sm" href={code.url} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
      <span className="small muted" style={{ marginLeft: 10 }}>Waiting for your message…</span>
    </div>
  );
}
