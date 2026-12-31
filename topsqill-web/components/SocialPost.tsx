"use client";

import { useCallback, useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { MediaSources } from "./MediaSources";
import { ShareToWhatsApp } from "./ShareToWhatsApp";

type Target = "facebook" | "instagram" | "youtube";
type Privacy = "public" | "unlisted" | "private";
type Status = { configured: boolean; connected: boolean; canPost?: boolean; username?: string | null; pageName?: string | null; channelName?: string | null };
type Job = { done: boolean; results: { target: Target; ok: boolean; error?: string; url?: string; note?: string }[] };

const NAMES: Record<Target, string> = { facebook: "Facebook Page", instagram: "Instagram", youtube: "YouTube" };
const TARGETS: Target[] = ["facebook", "instagram", "youtube"];

export function SocialPost() {
  const [status, setStatus] = useState<Partial<Record<Target, Status>>>({});
  const [targets, setTargets] = useState<Target[]>([]);
  const [media, setMedia] = useState<UploadedItem[]>([]);
  const [caption, setCaption] = useState("");
  const [title, setTitle] = useState("");
  const [privacy, setPrivacy] = useState<Privacy | "">("");
  const [kids, setKids] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<Job["results"]>([]);

  const load = useCallback(() => {
    for (const t of TARGETS) {
      clientApi<Status>(`/v1/${t}/status`).then((s) => setStatus((x) => ({ ...x, [t]: s }))).catch((e) => {
        // One service failing to answer mustn't look like the whole page is broken.
        if (t === "youtube") setStatus((x) => ({ ...x, youtube: { configured: false, connected: false } }));
        else setError((e as Error).message);
      });
    }
  }, []);
  useEffect(() => {
    load();
    const on = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== "topsqill-connected") return;
      setError(e.data.error ?? "");
      load();
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [load]);

  const allow = (t: Target) => {
    setError("");
    const url = `/api/${t}/start?post=1`;
    if (!window.open(url, t, "width=520,height=720")) window.location.href = url;
  };

  const disconnect = async (t: Target) => {
    setError("");
    await clientApi(`/v1/${t}`, { method: "DELETE" }).catch((e) => setError((e as Error).message));
    setTargets((x) => x.filter((y) => y !== t));
    load();
  };

  const ready = media.filter((m) => m.status === "ready");
  const videos = ready.filter((m) => m.media?.kind === "video").length;
  const chosen = targets.filter((t) => status[t]?.canPost);
  const problem = !chosen.length ? "Choose where to post."
    : !ready.length ? "Add a photo or a video."
    : ready.length < media.length ? "Wait for your files to finish uploading."
    : chosen.includes("facebook") && videos && ready.length > 1 ? "Facebook takes one video on its own, or photos only."
    : chosen.includes("youtube") && (videos !== 1 || ready.length > 1) ? "YouTube takes one video on its own."
    : chosen.includes("youtube") && !title.trim() ? "Give the YouTube video a title."
    : chosen.includes("youtube") && !privacy ? "Choose who can watch on YouTube."
    : chosen.includes("youtube") && kids === null ? "Say if the YouTube video is made for kids." : "";
  const onYouTube = chosen.includes("youtube");

  async function post() {
    setBusy(true); setError(""); setResults([]);
    try {
      const { id } = await clientApi<{ id: string }>("/v1/social/post", { method: "POST", body: { mediaIds: ready.map((m) => m.mediaId), caption, targets: chosen, ...(onYouTube ? { youtube: { title: title.trim(), privacy, madeForKids: kids } } : {}) } });
      for (;;) {
        await new Promise((r) => setTimeout(r, 3000));
        const job = await clientApi<Job>(`/v1/social/post/${id}`);
        setResults(job.results);
        if (!job.done) continue;
        // All went out: clear the form so the same post isn't sent twice by accident.
        if (job.results.every((r) => r.ok)) { setMedia([]); setCaption(""); setTitle(""); setPrivacy(""); setKids(null); }
        break;
      }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="card pad" style={{ display: "grid", gap: 18 }}>
      <div>
        <h3 style={{ fontSize: 14, marginBottom: 8 }}>1. Where</h3>
        <div style={{ display: "grid", gap: 8 }}>
          {TARGETS.map((t) => {
            const s = status[t];
            const name = t === "facebook" ? s?.pageName : t === "youtube" ? s?.channelName : s?.username ? `@${s.username}` : null;
            return (
              <div key={t} className="spread" style={{ gap: 10, flexWrap: "wrap", background: "var(--soft)", borderRadius: 12, padding: "10px 12px" }}>
                <label style={{ display: "flex", gap: 10, alignItems: "center", margin: 0, fontWeight: 400 }}>
                  <input type="checkbox" style={{ flex: "none", width: "auto" }} disabled={!s?.canPost || busy} checked={!!s?.canPost && targets.includes(t)}
                    onChange={(e) => setTargets((x) => (e.target.checked ? [...x, t] : x.filter((y) => y !== t)))} />
                  <span><b>{NAMES[t]}</b>{name ? <span className="muted small"> · {name}</span> : null}</span>
                </label>
                <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                {!s ? <span className="muted small">Checking…</span>
                  : !s.configured ? <span className="muted small">Not available yet</span>
                  : s.canPost ? <span className="small muted">Ready</span>
                  : <button type="button" className="btn btn-o sm" onClick={() => allow(t)}>{s.connected ? "Allow posting" : "Connect"}</button>}
                {s?.connected ? <button type="button" className="linklike small" disabled={busy} onClick={() => disconnect(t)}>Disconnect</button> : null}
                </span>
              </div>
            );
          })}
        </div>
        <p className="muted small" style={{ marginTop: 6 }}>Instagram needs a business or creator account. YouTube takes videos only. For WhatsApp Status, use the share button at the bottom.</p>
      </div>

      <div>
        <h3 style={{ fontSize: 14, marginBottom: 8 }}>2. Photos or a video</h3>
        <MediaSources uploads={["image", "video"]} room={10 - media.length} have={media.map((m) => m.mediaId)} onAdd={(items) => setMedia((m) => [...m, ...items].slice(0, 10))} />
        <MediaUploader items={media} onChange={setMedia} max={10} accept="image/*,video/*" title="Add photos or a video" hint="Up to 10. Instagram may refuse very tall or very wide photos." />
      </div>

      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="caption">3. Caption (optional){onYouTube ? <span className="muted"> · used as the YouTube description</span> : null}</label>
        <textarea id="caption" rows={4} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} />
      </div>

      {onYouTube ? (
        <div style={{ background: "var(--soft)", borderRadius: 12, padding: "12px 14px", display: "grid", gap: 12 }}>
          <b className="small">▶️ For YouTube{status.youtube?.channelName ? <span className="muted"> · {status.youtube.channelName}</span> : null}</b>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="yt-title">Video title</label>
            <input id="yt-title" maxLength={100} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="yt-privacy">Who can watch</label>
            <select id="yt-privacy" value={privacy} disabled={busy} onChange={(e) => setPrivacy(e.target.value as Privacy | "")}>
              <option value="">Choose…</option>
              <option value="public">Public: everyone</option>
              <option value="unlisted">Unlisted: only people with the link</option>
              <option value="private">Private: only you</option>
            </select>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }} disabled={busy}>
            <legend className="small" style={{ fontWeight: 700, marginBottom: 4 }}>Is this video made for kids?</legend>
            <div className="row" style={{ gap: 18 }}>
              {([[false, "No"], [true, "Yes"]] as const).map(([v, label]) => (
                <label key={label} className="row small" style={{ gap: 6, margin: 0, fontWeight: 400 }}>
                  <input type="radio" name="yt-kids" style={{ width: "auto" }} checked={kids === v} onChange={() => setKids(v)} /> {label}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="muted small" style={{ margin: 0 }}>
            By pressing Post now, you certify that this video complies with the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube Terms of Service</a>, including its <a href="https://www.youtube.com/t/community_guidelines" target="_blank" rel="noopener noreferrer">Community Guidelines</a>. Don&apos;t break anyone&apos;s copyright or privacy. See our <a href="/privacy#youtube" target="_blank">privacy policy</a>.
          </p>
        </div>
      ) : null}

      <div>
        <button type="button" className="btn btn-ai" disabled={busy || !!problem} onClick={post}>{busy ? "Posting…" : "Post now"}</button>
        {problem && !busy ? <span className="muted small" style={{ marginLeft: 10 }}>{problem}</span> : null}
        {busy ? <p className="muted small" style={{ marginTop: 6 }}>Videos can take a few minutes.</p> : null}
        {results.map((r) => <p key={r.target} className={r.ok ? "small" : "error"} role="status">{r.ok ? <>✓ Posted to {NAMES[r.target]}. {r.note} {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">Watch</a> : null}</> : `${NAMES[r.target]}: ${r.error}`}</p>)}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </div>

      <ShareToWhatsApp items={ready.map((m) => m.media).filter((m): m is NonNullable<typeof m> => !!m)} caption={caption} />
    </div>
  );
}
