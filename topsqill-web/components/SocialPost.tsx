"use client";

import { useCallback, useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { MediaSources } from "./MediaSources";
import { ShareToWhatsApp } from "./ShareToWhatsApp";

type Target = "facebook" | "instagram";
type Status = { configured: boolean; connected: boolean; canPost?: boolean; username?: string | null; pageName?: string | null };
type Job = { done: boolean; results: { target: Target; ok: boolean; error?: string }[] };

const NAMES: Record<Target, string> = { facebook: "Facebook Page", instagram: "Instagram" };
const TARGETS: Target[] = ["facebook", "instagram"];

export function SocialPost() {
  const [status, setStatus] = useState<Partial<Record<Target, Status>>>({});
  const [targets, setTargets] = useState<Target[]>([]);
  const [media, setMedia] = useState<UploadedItem[]>([]);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<Job["results"]>([]);

  const load = useCallback(() => {
    for (const t of TARGETS) {
      clientApi<Status>(`/v1/${t}/status`).then((s) => setStatus((x) => ({ ...x, [t]: s }))).catch((e) => setError((e as Error).message));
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
    : chosen.includes("facebook") && videos && ready.length > 1 ? "Facebook takes one video on its own, or photos only." : "";

  async function post() {
    setBusy(true); setError(""); setResults([]);
    try {
      const { id } = await clientApi<{ id: string }>("/v1/social/post", { method: "POST", body: { mediaIds: ready.map((m) => m.mediaId), caption, targets: chosen } });
      for (;;) {
        await new Promise((r) => setTimeout(r, 3000));
        const job = await clientApi<Job>(`/v1/social/post/${id}`);
        setResults(job.results);
        if (!job.done) continue;
        // All went out: clear the form so the same post isn't sent twice by accident.
        if (job.results.every((r) => r.ok)) { setMedia([]); setCaption(""); }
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
            const name = t === "facebook" ? s?.pageName : s?.username ? `@${s.username}` : null;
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
        <p className="muted small" style={{ marginTop: 6 }}>Instagram needs a business or creator account. For WhatsApp Status, use the share button at the bottom.</p>
      </div>

      <div>
        <h3 style={{ fontSize: 14, marginBottom: 8 }}>2. Photos or a video</h3>
        <MediaSources uploads={["image", "video"]} room={10 - media.length} have={media.map((m) => m.mediaId)} onAdd={(items) => setMedia((m) => [...m, ...items].slice(0, 10))} />
        <MediaUploader items={media} onChange={setMedia} max={10} accept="image/*,video/*" title="Add photos or a video" hint="Up to 10. Instagram may refuse very tall or very wide photos." />
      </div>

      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="caption">3. Caption (optional)</label>
        <textarea id="caption" rows={4} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} />
      </div>

      <div>
        <button type="button" className="btn btn-ai" disabled={busy || !!problem} onClick={post}>{busy ? "Posting…" : "Post now"}</button>
        {problem && !busy ? <span className="muted small" style={{ marginLeft: 10 }}>{problem}</span> : null}
        {busy ? <p className="muted small" style={{ marginTop: 6 }}>Videos can take a few minutes.</p> : null}
        {results.map((r) => <p key={r.target} className={r.ok ? "small" : "error"} role="status">{r.ok ? `✓ Posted to ${NAMES[r.target]}.` : `${NAMES[r.target]}: ${r.error}`}</p>)}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </div>

      <ShareToWhatsApp items={ready.map((m) => m.media).filter((m): m is NonNullable<typeof m> => !!m)} caption={caption} />
    </div>
  );
}
