"use client";

import { useEffect, useState } from "react";

const load = (url: string, thumb = false) => fetch("/api/proxy/v1/business/website-image", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, thumb }),
});

/**
 * Photos found on the member's own website by "Fill with AI". Clicking one adds
 * it to the gallery through the uploader; clicking it again takes it out.
 */
export function WebsitePhotos({ photos, present, room, onPick, onRemove }: {
  photos: { url: string; alt: string }[];
  /** File names now in the gallery. */
  present: string[]; room: number;
  onPick: (files: File[]) => void; onRemove: (fileName: string) => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  // Thumbnails come through our server: many sites don't let other sites display their pictures.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stopped = false;
    const made: string[] = [];
    const queue = [...photos];
    setThumbs({}); setErr(""); setLoading(queue.length > 0);
    // Four at a time. One that fails (an icon, a broken link) is simply left out.
    const worker = async () => {
      for (let p = queue.shift(); p && !stopped; p = queue.shift()) {
        const res = await load(p.url, true).catch(() => null);
        if (!res?.ok || stopped) continue;
        const src = URL.createObjectURL(await res.blob());
        made.push(src);
        const url = p.url;
        setThumbs((t) => ({ ...t, [url]: src }));
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]).then(() => { if (!stopped) setLoading(false); });
    return () => { stopped = true; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [photos]);

  const shown = photos.filter((p) => thumbs[p.url]);

  async function toggle(url: string) {
    if (picked[url] && present.includes(picked[url])) { onRemove(picked[url]); return; }
    if (room <= 0 || busy) return;
    setErr(""); setBusy(url);
    try {
      const res = await load(url);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? "That photo couldn't be added.");
      const file = `website-photo-${Date.now()}.jpg`;
      onPick([new File([await res.blob()], file, { type: "image/jpeg" })]);
      setPicked((m) => ({ ...m, [url]: file }));
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  }

  if (!photos.length) return null;
  return (
    <div className="bf-sugg">
      <div className="bf-sugg-h">
        <span>🌐 From your website <span style={{ fontWeight: 400, color: "var(--ink3)" }}>· {loading ? "finding photos…" : "click to add, click again to remove"}</span></span>
      </div>
      <div className="bf-tiles">
        {shown.map((p) => {
          const on = !!picked[p.url] && present.includes(picked[p.url]);
          return (
            <button key={p.url} type="button" className={`bf-tile${on ? " on" : ""}`} onClick={() => toggle(p.url)} title={p.alt || "Photo from your website"}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumbs[p.url]} alt={p.alt || "Photo from your website"} />
              <span className="bf-tick">{busy === p.url ? "…" : on ? "✓" : "+"}</span>
            </button>
          );
        })}
      </div>
      {!loading && !shown.length ? <p className="small muted">No usable photos found on your website. Upload your own above.</p> : null}
      {err ? <p className="error small" style={{ marginTop: 8 }}>{err}</p> : null}
      <p className="small" style={{ marginTop: 8, color: "var(--ink3)" }}>Pick only photos you own or have the right to use.</p>
    </div>
  );
}
