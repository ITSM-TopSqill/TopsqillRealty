"use client";

import { useEffect, useState } from "react";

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
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [err, setErr] = useState("");
  useEffect(() => { setHidden(new Set()); setErr(""); }, [photos]);

  const shown = photos.filter((p) => !hidden.has(p.url));
  // Tiny pictures are icons and badges, and a picture that won't load is no use.
  const hide = (url: string) => setHidden((h) => new Set(h).add(url));

  async function toggle(url: string) {
    if (picked[url] && present.includes(picked[url])) { onRemove(picked[url]); return; }
    if (room <= 0 || busy) return;
    setErr(""); setBusy(url);
    try {
      const res = await fetch("/api/proxy/v1/business/website-image", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }),
      });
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
        <span>🌐 From your website <span style={{ fontWeight: 400, color: "var(--ink3)" }}>· click to add, click again to remove</span></span>
      </div>
      <div className="bf-tiles">
        {shown.map((p) => {
          const on = !!picked[p.url] && present.includes(picked[p.url]);
          return (
            <button key={p.url} type="button" className={`bf-tile${on ? " on" : ""}`} onClick={() => toggle(p.url)} title={p.alt || "Photo from your website"}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.alt || "Photo from your website"} loading="lazy" referrerPolicy="no-referrer"
                onError={() => hide(p.url)}
                onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth < 200 || i.naturalHeight < 150) hide(p.url); }} />
              <span className="bf-tick">{busy === p.url ? "…" : on ? "✓" : "+"}</span>
            </button>
          );
        })}
      </div>
      {err ? <p className="error small" style={{ marginTop: 8 }}>{err}</p> : null}
      <p className="small" style={{ marginTop: 8, color: "var(--ink3)" }}>Pick only photos you own or have the right to use.</p>
    </div>
  );
}
