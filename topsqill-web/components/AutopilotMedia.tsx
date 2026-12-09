"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";
import { imageUrl } from "@/lib/format";
import { MediaUploader, type UploadedItem } from "@/components/MediaUploader";

type Review = { score: number; verdict: "great" | "good" | "weak" | "unusable"; reason: string; shows: string; issues: string[]; orientation: string | null };
type Item = {
  id: string; kind: string; status: string; urls: Record<string, string>; inGallery: boolean; uses: number; running: boolean; next: boolean; addedAt: string;
  review: Review | null; checking: boolean; checkNote: string | null; results: number | null;
};
const VERDICT: Record<Review["verdict"], { label: string; color: string }> = {
  great: { label: "Great", color: "#12B76A" }, good: { label: "Good", color: "#2E90FA" }, weak: { label: "Weak", color: "#B54708" }, unusable: { label: "Skipped", color: "#D92D20" },
};
type Data = { gallery: Item[]; fromCampaigns: Item[]; max: number; room: number; nextCount: number; photos: number; videos: number; tip: string | null; advice: string[] };

/** "Photos and videos for your ads" on the Autopilot page: what it can show, what runs now, what's next, and uploads. */
export function AutopilotMedia({ businessId }: { businessId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [uploads, setUploads] = useState<UploadedItem[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const saved = useRef(new Set<string>());

  useEffect(() => { clientApi<Data>(`/v1/autopilot/${businessId}/media`).then(setD).catch((e) => setErr((e as Error).message)); }, [businessId]);
  // While the AI is still checking some, look again every 20 seconds.
  const anyChecking = !!d && [...d.gallery, ...d.fromCampaigns].some((m) => m.checking);
  useEffect(() => {
    if (!anyChecking) return;
    const t = setInterval(() => { clientApi<Data>(`/v1/autopilot/${businessId}/media`).then(setD).catch(() => null); }, 20_000);
    return () => clearInterval(t);
  }, [anyChecking, businessId]);

  // Each upload joins the gallery as soon as it has finished processing.
  useEffect(() => {
    const ready = uploads.filter((u) => u.status === "ready" && !saved.current.has(u.mediaId));
    if (!ready.length) return;
    ready.forEach((u) => saved.current.add(u.mediaId));
    clientApi<Data>(`/v1/autopilot/${businessId}/media`, { method: "POST", body: { mediaIds: ready.map((u) => u.mediaId) } })
      .then((r) => { setD(r); setUploads((list) => list.filter((u) => !ready.some((x) => x.mediaId === u.mediaId))); setErr(null); })
      .catch((e) => { setErr((e as Error).message); ready.forEach((u) => saved.current.delete(u.mediaId)); });
  }, [uploads, businessId]);

  async function remove(id: string) {
    if (!confirm("Take this out of the gallery? Ads already running keep it; new campaigns won't use it.")) return;
    setBusy(id); setErr(null);
    try { setD(await clientApi<Data>(`/v1/autopilot/${businessId}/media/${id}`, { method: "DELETE" })); }
    catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }

  if (!d) return err ? <p className="error small" role="alert">{err}</p> : null;
  const room = d.room;

  const tile = (m: Item) => {
    const src = imageUrl(m, "card");
    const badge = m.running ? { t: "In the running ads", c: "#12B76A" } : m.next ? { t: "Next campaign", c: "#7C5CFF" } : null;
    return (
      <li key={m.id} style={{ listStyle: "none", border: "1px solid #EAECF0", borderRadius: 10, overflow: "hidden", background: "#fff" }}>
        <div style={{ position: "relative", aspectRatio: "1 / 1", background: "#F2F4F7", display: "grid", placeItems: "center" }}>
          {src ? <img src={src} alt={m.kind === "video" ? "Video" : "Photo"} style={{ width: "100%", height: "100%", objectFit: "cover" }} loading="lazy" />
            : <span className="small muted">{m.status === "ready" ? (m.kind === "video" ? "🎬 Video" : "Photo") : "Processing…"}</span>}
          {m.kind === "video" ? <span aria-hidden style={{ position: "absolute", left: 6, bottom: 6, background: "rgba(0,0,0,.6)", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11 }}>▶ Video</span> : null}
          {badge ? <span style={{ position: "absolute", left: 6, top: 6, background: badge.c, color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11, fontWeight: 700 }}>{badge.t}</span> : null}
        </div>
        <div className="small" style={{ padding: "6px 8px 0" }}>
          {m.review ? (
            <>
              <b style={{ color: VERDICT[m.review.verdict].color }}>{m.review.score}/10 · {VERDICT[m.review.verdict].label}</b>
              <span style={{ display: "block", lineHeight: 1.3, marginTop: 2 }}>{m.review.reason}</span>
            </>
          ) : m.checking ? <span className="muted">🔎 AI is checking…</span>
            : m.checkNote ? <span className="muted">{m.checkNote}</span> : null}
          {m.results != null && m.results !== 0 ? (
            <span style={{ display: "block", marginTop: 2, color: m.results > 0 ? "#12B76A" : "#B54708" }}>{m.results > 0 ? "▲ Ran in ads that brought cheaper enquiries" : "▼ Ran in ads that did poorly"}</span>
          ) : null}
        </div>
        <div className="small" style={{ padding: "6px 8px", display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
          <span className="muted">{m.uses ? `Used in ${m.uses} campaign${m.uses > 1 ? "s" : ""}` : "Not used yet"}</span>
          {m.inGallery ? <button type="button" className="btn btn-o" style={{ padding: "2px 8px", fontSize: 11 }} disabled={busy === m.id} onClick={() => remove(m.id)} aria-label="Take out of the gallery">Remove</button> : null}
        </div>
      </li>
    );
  };

  return (
    <section className="card pad" aria-labelledby="ap-media-h">
      <h3 id="ap-media-h" style={{ fontSize: 16, margin: 0 }}>📸 Photos and videos for your ads</h3>
      <p className="small muted" style={{ margin: "4px 0 10px", maxWidth: "75ch" }}>
        Autopilot only uses your real photos and videos; it never makes up pictures of properties. AI rates each one for ads (sharp, bright, shows the real property, not cluttered)
        and each new campaign picks up to 6: the best-rated first, preferring ones not used yet, and ones that ran in ads with cheaper enquiries.
        Ones rated unusable are skipped. Upright photos and short videos (under a minute) do best on Instagram.
        This is the same gallery as your business page: the first photo is its cover.
      </p>
      <p className="small" style={{ margin: "0 0 10px" }}>
        <b>{d.photos}</b> photo{d.photos === 1 ? "" : "s"} · <b>{d.videos}</b> video{d.videos === 1 ? "" : "s"} · the next campaign gets <b>{d.nextCount}</b>
      </p>
      {d.advice.length ? (
        <ul className="small" style={{ margin: "0 0 12px", paddingLeft: 18, display: "grid", gap: 3 }} aria-label="Suggestions">
          {d.advice.map((a, k) => <li key={k}>💡 {a}</li>)}
        </ul>
      ) : null}

      {d.gallery.length ? (
        <ul style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 10, padding: 0, margin: "0 0 12px" }}>{d.gallery.map(tile)}</ul>
      ) : <p className="small muted">The gallery is empty.</p>}

      {d.fromCampaigns.length ? (
        <>
          <h4 style={{ fontSize: 13, margin: "4px 0 6px" }}>Also used, from your earlier campaigns</h4>
          <ul style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 10, padding: 0, margin: "0 0 12px" }}>{d.fromCampaigns.map(tile)}</ul>
        </>
      ) : null}

      {room ? (
        <MediaUploader items={uploads} onChange={setUploads} max={room} accept="image/*,video/*" compact
          title="Add photos and videos" hint={`Room for ${room} more. Each one joins the gallery once it has finished processing.`} />
      ) : <p className="small">The gallery is full ({d.max}). Remove one to add another, or manage it on the <Link href={`/my-business/${businessId}/edit`}>Edit page</Link>.</p>}
      {err ? <p className="error small" role="alert" style={{ marginTop: 8 }}>{err}</p> : null}
    </section>
  );
}
