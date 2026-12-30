"use client";

import { useEffect, useState } from "react";
import type { Media } from "@/lib/types";

/** The file to hand over: MP4 for video, a JPEG for photos (WhatsApp may not take AVIF or WebP). */
export function shareUrl(m?: Media | null) {
  const u = m?.urls ?? {};
  return (m?.kind === "video" ? u.mp4 : u.full_jpeg ?? u.large_jpeg ?? u.card_jpeg ?? u.thumb_jpeg) ?? null;
}

/**
 * WhatsApp lets no app post a Status for someone, so this opens the phone's share
 * menu with the files; the member picks WhatsApp, then "My status".
 */
export function ShareToWhatsApp({ items, caption }: { items: Media[]; caption: string }) {
  const [files, setFiles] = useState<File[] | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const urls = items.map(shareUrl).filter((u): u is string => !!u);
  const key = urls.join("|");

  // Fetched ahead of the tap: phones only open the share menu straight from a tap.
  useEffect(() => {
    let stale = false;
    setFiles(null); setError("");
    if (!key) return;
    Promise.all(key.split("|").map(async (url, i) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const video = blob.type.startsWith("video");
      return new File([blob], `${video ? "video" : "photo"}-${i + 1}.${video ? "mp4" : "jpg"}`, { type: video ? "video/mp4" : "image/jpeg" });
    })).then((f) => { if (!stale) setFiles(f); })
      .catch(() => { if (!stale) setError("Couldn't get your files ready to share. Check your connection and add them again."); });
    return () => { stale = true; };
  }, [key]);

  function share() {
    setError(""); setCopied(false);
    const text = caption.trim();
    // Status often drops the text that comes with a file, so it's copied for pasting.
    if (text) navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {});
    if (files && navigator.canShare?.({ files })) {
      navigator.share({ files, ...(text ? { text } : {}) }).catch((e: Error) => {
        if (e.name !== "AbortError") setError("Your browser couldn't open the share menu. Try on your phone.");
      });
      return;
    }
    // No file sharing here (most computers): send the text and links instead.
    const links = urls.map((u) => new URL(u, window.location.origin).href);
    window.open(`https://wa.me/?text=${encodeURIComponent([text, ...links].filter(Boolean).join("\n"))}`, "_blank", "noopener");
  }

  return (
    <div style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
      <h3 style={{ fontSize: 14, marginBottom: 4 }}>WhatsApp Status</h3>
      <p className="muted small" style={{ marginBottom: 8 }}>No linking needed. On your phone, press the button, choose WhatsApp, then <b>My status</b>. On a computer it sends your text and links instead.</p>
      <button type="button" className="btn btn-o" disabled={!urls.length || !files} onClick={share}>🟢 Share to WhatsApp</button>
      {!urls.length ? <span className="muted small" style={{ marginLeft: 10 }}>Add a photo or a video.</span> : !files && !error ? <span className="muted small" style={{ marginLeft: 10 }}>Getting your files ready…</span> : null}
      {copied ? <p className="small" role="status" style={{ marginTop: 6 }}>Caption copied. Paste it if WhatsApp leaves it out.</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}
