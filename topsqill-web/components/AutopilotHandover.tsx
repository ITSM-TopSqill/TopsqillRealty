"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

type State = {
  autopilot: boolean; businessId: string | null; businessName: string | null; businessAutopilot: boolean;
  canHandOver: boolean; reason: string | null; monthlyInr: number | null; budgetInr: number; committedInr: number;
};
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** On a campaign page: hand this campaign to autopilot, or take it back. */
export function AutopilotHandover({ campaignId }: { campaignId: string }) {
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { clientApi<State>(`/v1/autopilot/campaigns/${campaignId}`).then(setS).catch(() => null); }, [campaignId]);
  if (!s || !s.businessId) return null;

  async function act(path: "hand-over" | "take-back") {
    if (path === "hand-over" && !confirm("Hand this campaign to autopilot? It will optimise it, end it early if it isn't working, start a fresh campaign when it ends, and count it in your monthly limit.")) return;
    if (path === "take-back" && !confirm("Take this campaign back from autopilot? It keeps running as it is; you manage it.")) return;
    setBusy(true); setErr(null);
    try { setS(await clientApi<State>(`/v1/autopilot/campaigns/${campaignId}/${path}`, { method: "POST" })); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const over = s.monthlyInr != null && !s.autopilot && s.committedInr + s.budgetInr > s.monthlyInr;
  return (
    <section className="card pad" style={{ borderLeft: `4px solid ${s.autopilot ? "#12B76A" : "#7C5CFF"}` }} aria-labelledby="handover-h">
      <div className="spread" style={{ flexWrap: "wrap", gap: 10, alignItems: "flex-start" }}>
        <div style={{ maxWidth: "64ch" }}>
          <h3 id="handover-h" style={{ fontSize: 16, margin: 0 }}>🤖 {s.autopilot ? "Managed by autopilot" : "Autopilot"}</h3>
          <p className="small muted" style={{ margin: "4px 0 0" }}>
            {s.autopilot
              ? <>Autopilot optimises this campaign, ends it early if it isn&apos;t working and starts a fresh one when it ends. <Link href={`/my-business/${s.businessId}/autopilot`}>See every step →</Link></>
              : <>Hand this campaign to autopilot: it optimises it hourly, ends it early if there&apos;s no enquiry after a fair week, starts a fresh campaign when it ends, and counts it in {s.businessName ?? "the business"}&apos;s monthly limit.</>}
          </p>
          {!s.autopilot && s.reason ? <p className="small" style={{ margin: "6px 0 0" }}>⚠️ {s.reason}{!s.businessAutopilot ? <> <Link href={`/my-business/${s.businessId}?tab=campaigns`}>Go there →</Link></> : null}</p> : null}
          {over ? <p className="small" style={{ margin: "6px 0 0" }}>Note: with this campaign, {inr(s.committedInr + s.budgetInr)} of the {inr(s.monthlyInr!)} monthly limit is used, so autopilot&apos;s next campaign waits until there&apos;s room.</p> : null}
        </div>
        {s.autopilot
          ? <button type="button" className="btn btn-o" disabled={busy} onClick={() => act("take-back")}>{busy ? "…" : "Take back"}</button>
          : <button type="button" className="btn btn-ai" disabled={busy || !s.canHandOver} onClick={() => act("hand-over")}>{busy ? "Handing over…" : "Hand over to autopilot"}</button>}
      </div>
      {err ? <p className="error small" role="alert" style={{ marginTop: 8 }}>{err}</p> : null}
    </section>
  );
}
