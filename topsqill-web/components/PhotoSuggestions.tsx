"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clientApi } from "@/lib/api";

/**
 * AI images and photo suggestions around a photo uploader (business pages and business
 * listings): designed covers drawn in the browser, stock photos matched by AI
 * (Pexels), AI-made images from a description, and Enhance my photo
 * (image-to-image). Clicking adds a photo through the uploader; clicking an
 * added one takes it out again.
 */

const SECTOR_EMOJI: Record<string, string> = {
  realty: "🏠", property: "🏗️", ecommerce: "🛍️", education: "🎓", healthcare: "🩺", finance: "💼", automotive: "🚗",
  hospitality: "🍽️", technology: "💻", b2b: "🤝", entertainment: "🎉", home_services: "🛠️", other: "✨",
};
const COVER_STYLES = [
  { name: "Brand", bg: ["#E5487A", "#8B4FEA", "#2F7FE6"], ink: "#FFFFFF", sub: "rgba(255,255,255,.85)" },
  { name: "Midnight", bg: ["#1F1D33", "#2C2659", "#3B2F86"], ink: "#FFFFFF", sub: "rgba(255,255,255,.75)" },
  { name: "Light", bg: ["#FFF7F2", "#F4EEFF", "#EAF3FF"], ink: "#1F1D33", sub: "#5F5C75" },
];

/** A designed cover (gradient, business name, type) drawn in the browser. */
function drawCover(style: (typeof COVER_STYLES)[number], name: string, line: string, emoji: string): HTMLCanvasElement {
  const W = 1600, H = 900;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, H, W, 0);
  style.bg.forEach((col, i) => grad.addColorStop(i / (style.bg.length - 1), col));
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // Soft circles for depth.
  g.globalAlpha = style.ink === "#FFFFFF" ? 0.09 : 0.35;
  g.fillStyle = style.ink === "#FFFFFF" ? "#FFFFFF" : "#E9E2FF";
  g.beginPath(); g.arc(W * 0.86, H * 0.18, 300, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(W * 0.1, H * 1.02, 260, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  g.textBaseline = "alphabetic";
  // Emoji need an emoji font; the page font has none (it drew a blank box).
  g.font = `130px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  g.fillText(emoji, 110, 290);
  g.fillStyle = style.ink;
  let size = 112;
  const words = (name || "Your business").split(/\s+/);
  let lines: string[] = [];
  for (; size >= 64; size -= 8) {
    g.font = `800 ${size}px ${font}`;
    lines = []; let cur = "";
    for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width > W - 220 && cur) { lines.push(cur); cur = w; } else cur = t; }
    lines.push(cur);
    if (lines.length <= 2) break;
  }
  lines.slice(0, 2).forEach((l, i) => g.fillText(l, 110, 470 + i * (size + 14)));
  g.font = `600 50px ${font}`;
  g.fillStyle = style.sub;
  g.fillText(line.slice(0, 60), 110, 470 + Math.min(2, lines.length) * (size + 14) + 36);
  return c;
}

type Stock = { id: number; thumb: string; alt: string; photographer: string; photographerUrl: string; pageUrl: string };

export function PhotoSuggestions({ name, line: lineOverride, industryId, industryLabel, sector, products, about, ask = 0, room, max = 11, onPick, present, onRemove, children }: {
  /** The photo uploader; AI images open above it from a button at its top right. */
  children: ReactNode;
  /** The big text on designed covers (business or listing name). */
  name: string;
  /** The smaller line on designed covers; defaults to the industry. */
  line?: string;
  industryId: string; industryLabel?: string; sector?: string; products?: string; about?: string;
  /** Bumped when AI fills the form, to fetch fresh suggestions. */
  ask?: number; room: number; max?: number; onPick: (files: File[]) => void;
  /** File names now in the gallery: a suggestion shows as added only while its file is still there. */
  present: string[];
  /** Clicking an added suggestion takes it out of the gallery again. */
  onRemove: (fileName: string) => void;
}) {
  const [stock, setStock] = useState<{ configured: boolean; photos: Stock[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // Which file each suggestion was added as. A suggestion counts as added only
  // while that file is still in the gallery, so removing a photo there frees
  // its tile to be picked again.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const presentSet = useMemo(() => new Set(present), [present]);
  const added = { has: (k: string) => !!picked[k] && presentSet.has(picked[k]) };
  /** Adds a suggestion, or takes it out again if it's already added. Returns true when the caller should add it. */
  function toggle(key: string) {
    if (added.has(key)) { onRemove(picked[key]); return false; }
    return room > 0;
  }
  const [err, setErr] = useState("");
  const [ai, setAi] = useState<{ available: boolean; left: number; perDay: number } | null>(null);
  const [aiImgs, setAiImgs] = useState<{ key: string; url: string; prompt: string; enhanced?: boolean }[]>([]);
  const [making, setMaking] = useState(false);
  const [aiMode, setAiMode] = useState<"describe" | "enhance">("describe");
  const [ownPrompt, setOwnPrompt] = useState("");
  const [enhanceNote, setEnhanceNote] = useState("");
  const [enhanceSrc, setEnhanceSrc] = useState<{ url: string; w: number; h: number } | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { clientApi<{ available: boolean; left: number; perDay: number }>("/v1/business/ai-images/status").then(setAi).catch(() => setAi(null)); }, []);

  async function makeAi() {
    setErr(""); setMaking(true);
    try {
      const r = await clientApi<{ images: { image: string; prompt: string }[]; left: number }>("/v1/business/ai-images", {
        method: "POST", body: { industryId: industryId || undefined, name: name || undefined, products: products || undefined, description: about?.slice(0, 2000) || undefined, prompt: ownPrompt.trim() || undefined, count: 3 },
      });
      const stamp = Date.now();
      setAiImgs((xs) => [...r.images.map((im, i) => ({ key: `ai-${stamp}-${i}`, url: im.image, prompt: im.prompt })), ...xs]);
      setAi((a) => (a ? { ...a, left: r.left } : a));
    } catch (e) { setErr((e as Error).message || "Couldn't make images."); }
    finally { setMaking(false); }
  }
  /** Shrinks the chosen photo to at most 1024 px as a JPEG, ready to send. */
  async function loadPhoto(file: File) {
    setErr("");
    if (!file.type.startsWith("image/")) { setErr("Choose a photo (JPEG, PNG or WebP)."); return; }
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) { setErr("Couldn't read that photo."); return; }
    const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    setEnhanceSrc({ url: c.toDataURL("image/jpeg", 0.88), w: c.width, h: c.height });
  }
  async function enhance() {
    if (!enhanceSrc) return;
    setErr(""); setMaking(true);
    try {
      const r = await clientApi<{ image: string; prompt: string; left: number }>("/v1/business/ai-images/enhance", {
        method: "POST", body: { image: enhanceSrc.url, width: enhanceSrc.w, height: enhanceSrc.h, prompt: enhanceNote.trim() || undefined },
      });
      setAiImgs((xs) => [{ key: `ai-${Date.now()}-e`, url: r.image, prompt: r.prompt, enhanced: true }, ...xs]);
      setAi((a) => (a ? { ...a, left: r.left } : a));
    } catch (e) { setErr((e as Error).message || "Couldn't enhance the photo."); }
    finally { setMaking(false); }
  }

  async function pickAi(im: { key: string; url: string }) {
    if (!toggle(im.key)) return;
    setBusy(im.key);
    const blob = await (await fetch(im.url)).blob();
    const file = `ai-image-${im.key}-${Date.now()}.jpg`;
    onPick([new File([blob], file, { type: "image/jpeg" })]);
    setPicked((m) => ({ ...m, [im.key]: file })); setBusy(null);
  }

  const line = lineOverride?.trim() || (industryLabel && industryId !== "other" ? industryLabel : products?.split(/[,.\n]/)[0]?.trim()) || "Now on Topsqill";
  const emoji = SECTOR_EMOJI[sector ?? "other"] ?? "✨";
  // Drawn after the page loads: the server can't draw them, and rendering them straight away
  // would not match what it sent.
  const [covers, setCovers] = useState<{ key: string; name: string; url: string }[]>([]);
  useEffect(() => {
    setCovers(COVER_STYLES.map((st) => ({ key: `cover-${st.name}`, name: st.name, url: drawCover(st, name.trim(), line, emoji).toDataURL("image/jpeg", 0.9) })));
  }, [name, line, emoji]);

  async function find() {
    setErr(""); setLoading(true);
    try {
      setStock(await clientApi<{ configured: boolean; photos: Stock[] }>("/v1/business/photo-ideas", {
        method: "POST", body: { industryId: industryId || undefined, name: name || undefined, products: products || undefined, description: about?.slice(0, 2000) || undefined },
      }));
    } catch (e) { setErr((e as Error).message || "Couldn't load suggestions."); }
    finally { setLoading(false); }
  }
  useEffect(() => { if (ask > 0) void find(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ask]);

  async function pickCover(c: { key: string; name: string; url: string }) {
    if (!toggle(c.key)) return;
    setBusy(c.key);
    const blob = await (await fetch(c.url)).blob();
    const file = `${(name || "business").replace(/[^\w-]+/g, "-").toLowerCase()}-cover-${c.name.toLowerCase()}-${Date.now()}.jpg`;
    onPick([new File([blob], file, { type: "image/jpeg" })]);
    setPicked((m) => ({ ...m, [c.key]: file })); setBusy(null);
  }
  async function pickStock(p: Stock) {
    const key = `stock-${p.id}`;
    if (!toggle(key)) return;
    setErr(""); setBusy(key);
    try {
      const res = await fetch(`/api/proxy/v1/business/stock-photo/${p.id}`);
      if (!res.ok) throw new Error("That photo isn't available any more.");
      const blob = await res.blob();
      const file = `photo-${p.id}-${Date.now()}.jpg`;
      onPick([new File([blob], file, { type: blob.type || "image/jpeg" })]);
      setPicked((m) => ({ ...m, [key]: file }));
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  }

  const tick = (key: string) => <span className="bf-tick">{busy === key ? "…" : added.has(key) ? "✓" : "+"}</span>;

  return (
    <>
      {ai?.available ? (
        <div className="row" style={{ justifyContent: "flex-end", marginBottom: 8 }}>
          <button type="button" className="btn btn-ai sm" aria-expanded={aiOpen} aria-controls="ai-images" onClick={() => setAiOpen((o) => !o)}>
            {aiOpen ? "Close AI images" : "✨ Create images with AI"}
          </button>
        </div>
      ) : null}
      {ai?.available && aiOpen ? (
        <div className="bf-sugg" id="ai-images" style={{ marginTop: 0, marginBottom: 12 }}>
          <div className="bf-sugg-h">
            <span>✨ AI images <span style={{ fontWeight: 400, color: "var(--ink3)" }}>· {ai.left} of {ai.perDay} left today</span></span>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className={`chip${aiMode === "describe" ? " on" : ""}`} onClick={() => setAiMode("describe")}>Create from a description</button>
              <button type="button" className={`chip${aiMode === "enhance" ? " on" : ""}`} onClick={() => setAiMode("enhance")}>Enhance my photo</button>
            </div>
          </div>
          {ai.left <= 0 ? <p className="small muted" role="status" style={{ margin: "0 0 8px" }}>You've used all {ai.perDay} AI images for today. More are available from 5:30 am. Until then, upload your own photo.</p> : null}
          {aiMode === "describe" ? (
            <div className="col" style={{ gap: 8, marginBottom: 12 }}>
              <textarea value={ownPrompt} onChange={(e) => setOwnPrompt(e.target.value)} rows={2} maxLength={1000}
                style={{ border: "1.5px solid var(--line)", borderRadius: 12, padding: "10px 12px", background: "var(--card)", resize: "vertical" }}
                placeholder="Describe the images you want, e.g. a modern bakery counter with fresh cakes and warm lights. Leave empty and AI writes it from your business details." />
              <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
                {!ownPrompt.trim() && !name.trim() && !industryId && !products?.trim() ? <span className="small muted" style={{ marginRight: "auto" }}>Write a description, or fill in the business name or industry first.</span> : null}
                <button type="button" className="btn btn-ai sm" disabled={making || ai.left <= 0 || (!ownPrompt.trim() && !name.trim() && !industryId && !products?.trim())} onClick={makeAi}>
                  {making ? "Creating… (about 10 s)" : "Create 3 images"}
                </button>
              </div>
            </div>
          ) : (
            <div className="col" style={{ gap: 8, marginBottom: 12 }}>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadPhoto(f); e.target.value = ""; }} />
              <div className="row" style={{ gap: 12, alignItems: "center" }}>
                {enhanceSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={enhanceSrc.url} alt="Your photo" style={{ width: 120, height: 80, objectFit: "cover", borderRadius: 10, border: "1px solid var(--line)" }} />
                ) : null}
                <button type="button" className="btn btn-o sm" onClick={() => fileRef.current?.click()}>{enhanceSrc ? "Choose another photo" : "Choose a photo"}</button>
                <span className="small muted">AI improves the light, colour and sharpness and keeps what&apos;s in it.</span>
              </div>
              <input value={enhanceNote} onChange={(e) => setEnhanceNote(e.target.value)} maxLength={600}
                style={{ border: "1.5px solid var(--line)", borderRadius: 12, padding: "10px 12px", background: "var(--card)" }}
                placeholder="Optional: what to change, e.g. make the background white, warmer light" />
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-ai sm" disabled={making || !enhanceSrc || ai.left <= 0} onClick={enhance}>
                  {making ? "Enhancing… (about 10 s)" : "Enhance photo"}
                </button>
              </div>
            </div>
          )}
          {aiImgs.length ? (
            <div className="bf-tiles">
              {aiImgs.map((im) => (
                <button key={im.key} type="button" className={`bf-tile${added.has(im.key) ? " on" : ""}`} onClick={() => pickAi(im)} title={im.prompt}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={im.url} alt={`AI-generated image: ${im.prompt}`} />
                  {tick(im.key)}
                  <span className="bf-cap">{im.enhanced ? "✨ AI-enhanced" : "✨ AI-generated"}</span>
                </button>
              ))}
            </div>
          ) : null}
          {err ? <p className="error small" style={{ marginTop: 8 }}>{err}</p> : null}
          {room <= 0 ? <p className="small muted" style={{ marginTop: 8 }}>You&apos;ve reached {max} photos. Remove one to add another.</p> : null}
          {aiImgs.length ? <p className="small" style={{ marginTop: 8, color: "var(--ink3)" }}>AI-generated, not photos of your business. Pick ones that honestly show what you offer.</p> : null}
        </div>
      ) : null}
      {children}
    <div className="bf-sugg">
      <div className="bf-sugg-h">
        <span>✨ Suggested for your business <span style={{ fontWeight: 400, color: "var(--ink3)" }}>· click to add, click again to remove</span></span>
        <button type="button" className="btn btn-g sm" disabled={loading} onClick={find}>{loading ? "Finding…" : stock ? "More photos" : "Find photos"}</button>
      </div>
      <div className="bf-tiles">
        {covers.map((c) => (
          <button key={c.key} type="button" className={`bf-tile${added.has(c.key) ? " on" : ""}`} onClick={() => pickCover(c)} title={`Designed cover (${c.name})`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c.url} alt={`Designed cover, ${c.name} style`} />
            {tick(c.key)}
            <span className="bf-cap">Designed cover · {c.name}</span>
          </button>
        ))}
        {stock?.photos.map((p) => {
          const key = `stock-${p.id}`;
          return (
            <button key={key} type="button" className={`bf-tile${added.has(key) ? " on" : ""}`} onClick={() => pickStock(p)} title={p.alt}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.thumb} alt={p.alt} loading="lazy" />
              {tick(key)}
              <span className="bf-cap">📷 {p.photographer}</span>
            </button>
          );
        })}
      </div>
      {err ? <p className="error small" style={{ marginTop: 8 }}>{err}</p> : null}
      {room <= 0 ? <p className="small muted" style={{ marginTop: 8 }}>You&apos;ve reached {max} photos. Remove one to add another.</p> : null}
      {stock && !stock.configured ? (
        <p className="small muted" style={{ marginTop: 8 }}>Photo suggestions aren&apos;t switched on yet, so only designed covers are shown.</p>
      ) : stock && stock.photos.length === 0 ? (
        <p className="small muted" style={{ marginTop: 8 }}>No matching photos found. Try adding what you sell, then Find photos again.</p>
      ) : null}
      {stock?.photos.length ? (
        <p className="small" style={{ marginTop: 8, color: "var(--ink3)" }}>
          Photos provided by <a href="https://www.pexels.com" target="_blank" rel="noopener noreferrer">Pexels</a>, free to use. Check a photo fits your business before using it.
        </p>
      ) : null}
    </div>
    </>
  );
}
