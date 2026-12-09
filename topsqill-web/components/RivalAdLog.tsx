"use client";
import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";

type RivalAd = { id: string; pageName: string | null; headline: string | null; body: string | null; offer: string | null; seenOn: string };
type Competitor = { id: string; name: string; status: string };

/**
 * Rival ads logged by hand: Meta's Ad Library doesn't list ordinary Indian ads, so the member notes
 * the ones they see (on Facebook, Instagram or a portal). The weekly count feeds the campaign
 * suggestion "rivals started N new ads this week".
 */
export function RivalAdLog() {
  const [data, setData] = useState<{ items: RivalAd[]; thisWeek: number; lastWeek: number } | null>(null);
  const [rivals, setRivals] = useState<Competitor[]>([]);
  const [f, setF] = useState({ pageName: "", headline: "", body: "", offer: "", seenOn: new Date().toISOString().slice(0, 10) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = () => clientApi<{ items: RivalAd[]; thisWeek: number; lastWeek: number }>("/v1/competitive-intelligence/rival-ads").then(setData).catch((e) => setErr((e as Error).message));
  useEffect(() => {
    load();
    clientApi<{ items: Competitor[] } | Competitor[]>("/v1/competitive-intelligence/competitors")
      .then((r) => setRivals((Array.isArray(r) ? r : r.items).filter((c) => c.status !== "rejected"))).catch(() => {});
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const competitorId = rivals.find((r) => r.name.toLowerCase() === f.pageName.trim().toLowerCase())?.id;
      await clientApi("/v1/competitive-intelligence/rival-ads", { method: "POST", body: { ...f, competitorId } });
      setF({ ...f, headline: "", body: "", offer: "" });
      await load();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function remove(id: string) {
    try { await clientApi(`/v1/competitive-intelligence/rival-ads/${id}`, { method: "DELETE" }); await load(); } catch (e) { setErr((e as Error).message); }
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <section className="card" style={{ padding: 18, marginBottom: 16 }} aria-labelledby="rival-ads-h">
      <h2 id="rival-ads-h" style={{ fontSize: 16, margin: 0 }}>Rivals&apos; ads you&apos;ve seen</h2>
      <p className="muted small" style={{ margin: "4px 0 12px", maxWidth: "70ch" }}>
        Meta&apos;s Ad Library doesn&apos;t list ordinary ads shown in India, so note the rival ads you come across here.
        When rivals start noticeably more ads in a week, your running campaigns get a heads-up that costs may rise.
      </p>
      {data ? (
        <p className="small" style={{ fontWeight: 700, margin: "0 0 10px" }}>
          {data.thisWeek} new this week · {data.lastWeek} last week
        </p>
      ) : null}
      <form onSubmit={add} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <label className="field">Rival
          <input list="rival-names" value={f.pageName} onChange={set("pageName")} required maxLength={160} placeholder="e.g. Magicbricks" />
          <datalist id="rival-names">{rivals.map((r) => <option key={r.id} value={r.name} />)}</datalist>
        </label>
        <label className="field">Headline
          <input value={f.headline} onChange={set("headline")} maxLength={200} placeholder="What the ad says in bold" />
        </label>
        <label className="field">Offer, if any
          <input value={f.offer} onChange={set("offer")} maxLength={200} placeholder="e.g. No brokerage, 10:90 plan" />
        </label>
        <label className="field">Seen on
          <input type="date" value={f.seenOn} max={new Date().toISOString().slice(0, 10)} onChange={set("seenOn")} />
        </label>
        <label className="field" style={{ gridColumn: "1 / -1" }}>Ad text
          <textarea rows={2} value={f.body} onChange={set("body")} maxLength={600} placeholder="The main text of the ad" />
        </label>
        <div style={{ gridColumn: "1 / -1" }}>
          <button type="submit" className="btn btn-p sm" disabled={busy || !f.pageName.trim() || (!f.headline.trim() && !f.body.trim())}>{busy ? "Saving…" : "+ Log this ad"}</button>
        </div>
      </form>
      {err ? <p className="small" role="alert" style={{ color: "var(--danger, #b42318)", marginTop: 8 }}>{err}</p> : null}
      {data?.items.length ? (
        <ul className="small" style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "grid", gap: 6 }}>
          {data.items.map((a) => (
            <li key={a.id} style={{ borderTop: "1px solid var(--line, #e7e5ef)", paddingTop: 6, display: "flex", gap: 8, justifyContent: "space-between" }}>
              <span>
                <b>{a.pageName}</b>
                <span className="muted"> · {new Date(a.seenOn).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</span>
                {a.headline ? <> · {a.headline}</> : null}
                {a.offer ? <span className="muted"> · offer: {a.offer}</span> : null}
                {a.body ? <div className="muted">{a.body}</div> : null}
              </span>
              <button type="button" className="btn btn-g sm" onClick={() => remove(a.id)} aria-label={`Remove ${a.pageName}'s ad`}>Remove</button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
