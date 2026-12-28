"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { clientApi } from "@/lib/api";
import type { UploadedItem } from "./MediaUploader";
import type { Media } from "@/lib/types";

/**
 * Create a creative: a ready-to-run ad image. Pick the picture (made by AI
 * from a description, or your own photo, optionally enhanced), then design
 * it: format, layout, colours, headline, line and button, with AI edits to
 * the picture itself ("make the background white"). "Add to ad" hands the
 * finished JPEG to the campaign's photo uploader.
 */

const FORMATS = [
  { id: "square", label: "Square 1:1", sub: "Feed", w: 1080, h: 1080 },
  { id: "story", label: "Story 9:16", sub: "Stories, Reels, Shorts", w: 1080, h: 1920 },
  { id: "wide", label: "Wide 1.91:1", sub: "Google, LinkedIn", w: 1200, h: 628 },
] as const;
const LAYOUTS = [
  { id: "bottom", label: "Bottom band" }, { id: "top", label: "Top band" }, { id: "card", label: "Centre card" }, { id: "photo", label: "Photo only" },
] as const;
const STYLES = [
  { id: "brand", label: "Brand", a: "#6A3FE0", b: "#D9668C", ink: "#FFFFFF", btnBg: "#FFFFFF", btnInk: "#1F1D33" },
  { id: "dark", label: "Dark", a: "#0E0B22", b: "#2B2457", ink: "#FFFFFF", btnBg: "#F5C542", btnInk: "#1F1D33" },
  { id: "light", label: "Light", a: "#FFFFFF", b: "#F3F0FA", ink: "#1F1D33", btnBg: "#6A3FE0", btnInk: "#FFFFFF" },
] as const;

/** The most pictures one video shows (the server takes no more). */
const MAX_SLIDES = 5;
/** At least three, so the words have time to build up. */
const slideCount = (pictures: number) => Math.min(Math.max(pictures, 3), MAX_SLIDES);
/** Four seconds each, overlapping by the fade, as the server makes it. */
const videoLength = (pictures: number) => Math.round(slideCount(pictures) * 3.4 + 0.6);

type Fmt = (typeof FORMATS)[number]["id"];
type Lay = (typeof LAYOUTS)[number]["id"];
type Sty = (typeof STYLES)[number]["id"];
type Pic = { url: string; w: number; h: number };

function loadImg(url: string) {
  return new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
}

/** Splits text into lines that fit maxW, at most maxLines (the last one gets an ellipsis if cut). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + "…"; }
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

type Design = { fmt: Fmt; layout: Lay; style: Sty; headline: string; line: string; button: string; brand: string; focus: number;
  /** How far the bottom band sits above the edge, as a share of the height (Shorts and Reels cover the bottom). */
  lift?: number };

function draw(canvas: HTMLCanvasElement, img: HTMLImageElement, d: Design, font: string) {
  const f = FORMATS.find((x) => x.id === d.fmt)!;
  const st = STYLES.find((x) => x.id === d.style)!;
  canvas.width = f.w; canvas.height = f.h;
  const ctx = canvas.getContext("2d")!;
  const W = f.w, H = f.h, u = Math.min(W, H) / 1080;

  // Picture: cover-fit, with the slider choosing which part stays in view.
  const s = Math.max(W / img.width, H / img.height);
  const iw = img.width * s, ih = img.height * s;
  const t = d.focus / 100;
  ctx.drawImage(img, (W - iw) * (iw > W ? t : 0.5), (H - ih) * (ih > H ? t : 0.5), iw, ih);
  if (d.layout === "photo") return;

  const pad = 64 * u;
  const hSize = (d.fmt === "wide" ? 58 : 76) * u, lSize = (d.fmt === "wide" ? 28 : 34) * u, bSize = 32 * u, brandSize = 26 * u;
  const maxW = (d.layout === "card" ? W * 0.78 : W) - pad * 2;
  ctx.textBaseline = "top";
  ctx.font = `800 ${hSize}px ${font}`;
  const hl = d.headline ? wrap(ctx, d.headline, maxW, 3) : [];
  ctx.font = `500 ${lSize}px ${font}`;
  const ll = d.line ? wrap(ctx, d.line, maxW, 2) : [];
  const btnH = d.button ? bSize * 2.1 : 0;
  const block = (d.brand ? brandSize * 1.8 : 0) + hl.length * hSize * 1.12 + (ll.length ? 14 * u + ll.length * lSize * 1.35 : 0) + (btnH ? 30 * u + btnH : 0);

  let x = pad, y: number, align: CanvasTextAlign = "left";
  if (d.layout === "card") {
    const cw = W * 0.78 + 0, ch = block + pad * 1.4;
    const cx = (W - cw) / 2, cy = (H - ch) / 2;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 40 * u;
    const g = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch); g.addColorStop(0, st.a); g.addColorStop(1, st.b);
    ctx.fillStyle = g; ctx.globalAlpha = st.id === "light" ? 0.94 : 0.9; roundRect(ctx, cx, cy, cw, ch, 28 * u); ctx.fill(); ctx.restore();
    x = W / 2; y = cy + pad * 0.7; align = "center";
  } else {
    const bandH = block + pad * 1.6;
    const top = d.layout === "top";
    const by = top ? 0 : H - bandH - H * (d.lift ?? 0);
    const g = ctx.createLinearGradient(0, top ? bandH : by, 0, top ? 0 : H);
    const solid = st.id === "light" ? "rgba(255,255,255,.96)" : st.id === "dark" ? "rgba(14,11,34,.92)" : "rgba(106,63,224,.93)";
    g.addColorStop(0, solid.replace(/[\d.]+\)$/, "0)")); g.addColorStop(0.28, solid); g.addColorStop(1, st.id === "brand" ? "rgba(217,102,140,.95)" : solid);
    ctx.fillStyle = g; ctx.fillRect(0, top ? 0 : by - pad * 0.6, W, top ? bandH + pad * 0.6 : H - (by - pad * 0.6));
    y = top ? pad * 0.8 : by + pad * 0.6;
  }
  ctx.textAlign = align;
  if (d.brand) {
    ctx.font = `700 ${brandSize}px ${font}`; ctx.fillStyle = st.ink; ctx.globalAlpha = 0.85;
    ctx.fillText(d.brand.toUpperCase(), x, y); ctx.globalAlpha = 1; y += brandSize * 1.8;
  }
  ctx.font = `800 ${hSize}px ${font}`; ctx.fillStyle = st.ink;
  for (const l of hl) { ctx.fillText(l, x, y); y += hSize * 1.12; }
  if (ll.length) {
    y += 14 * u; ctx.font = `500 ${lSize}px ${font}`; ctx.globalAlpha = 0.92;
    for (const l of ll) { ctx.fillText(l, x, y); y += lSize * 1.35; }
    ctx.globalAlpha = 1;
  }
  if (d.button) {
    y += 30 * u;
    ctx.font = `800 ${bSize}px ${font}`;
    const bw = ctx.measureText(d.button).width + bSize * 2;
    const bx = align === "center" ? x - bw / 2 : x;
    ctx.fillStyle = st.btnBg; roundRect(ctx, bx, y, bw, btnH, btnH / 2); ctx.fill();
    ctx.fillStyle = st.btnInk; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(d.button, bx + bw / 2, y + btnH / 2);
  }
}

export function CreativeStudio({ businessId, headline, text, onAdd, onVideo, videoOnly = false, onClose }: {
  businessId?: string; headline: string; text: string;
  onAdd: (file: File) => void; onClose: () => void;
  /** Offers "Make a video"; returns why the video couldn't be added, or nothing when it was. */
  onVideo?: (item: UploadedItem) => string | void;
  videoOnly?: boolean;
}) {
  const [video, setVideo] = useState<{ id: string; url: string; media: Media } | null>(null);
  const [speak, setSpeak] = useState(true);
  const [speaker, setSpeaker] = useState<"female" | "male">("female");
  const [script, setScript] = useState<string | null>(null); // null = follow the words on the image
  const [biz, setBiz] = useState<{ name: string; industryId: string; products?: string } | null>(null);
  const [ai, setAi] = useState<{ available: boolean; left: number; perDay: number } | null>(null);
  const [src, setSrc] = useState<"ai" | "photo">("ai");
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState<string[]>([]);
  const [history, setHistory] = useState<Pic[]>([]); // the picture and its AI edits; last is current
  const [editNote, setEditNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [d, setD] = useState<Design>({ fmt: "square", layout: "bottom", style: "brand", headline, line: text.slice(0, 120), button: "Enquire now", brand: "", focus: 50 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const [previews, setPreviews] = useState<string[]>([]); // each picture with the words already on it
  const fileRef = useRef<HTMLInputElement>(null);
  const pic = history[history.length - 1] ?? null;
  const font = useMemo(() => (typeof document === "undefined" ? "sans-serif" : getComputedStyle(document.body).fontFamily || "sans-serif"), []);

  useEffect(() => {
    clientApi<{ available: boolean; left: number; perDay: number }>("/v1/business/ai-images/status").then(setAi).catch(() => setAi(null));
    if (businessId) clientApi<{ name: string; industryId: string; products: string | null }>(`/v1/business/${businessId}`)
      .then((b) => { setBiz({ name: b.name, industryId: b.industryId, products: b.products ?? undefined }); setD((x) => ({ ...x, brand: x.brand || b.name })); }).catch(() => {});
  }, [businessId]);

  useEffect(() => {
    if (!pic || !canvas.current) return;
    let live = true;
    loadImg(pic.url).then((img) => { if (live && canvas.current) draw(canvas.current, img, d, font); }).catch(() => {});
    return () => { live = false; };
  }, [pic, d, font]);

  useEffect(() => {
    let live = true;
    setPreviews([]);
    Promise.all(options.map(async (u) => {
      const c = document.createElement("canvas");
      draw(c, await loadImg(u), d, font);
      return c.toDataURL("image/jpeg", 0.85);
    })).then((p) => { if (live) setPreviews(p); }).catch(() => {});
    return () => { live = false; };
  }, [options, d, font]);

  const set = (p: Partial<Design>) => setD((x) => ({ ...x, ...p }));

  async function generate() {
    setErr(""); setBusy("gen"); setOptions([]);
    try {
      const r = await clientApi<{ images: { image: string }[]; left: number; overlay?: { headline: string; line: string; phone: string } | null }>("/v1/business/ai-images", {
        method: "POST",
        body: { prompt: (prompt.trim() || `${headline} ${text}`.trim() || undefined)?.slice(0, 1000), name: biz?.name, industryId: biz?.industryId, products: biz?.products?.slice(0, 2000), count: 3 },
      });
      setOptions(r.images.map((i) => i.image)); setAi((a) => (a ? { ...a, left: r.left } : a));
      // The AI only draws; the words and number are typed on top, so they're spelt right.
      const o = r.overlay;
      if (o && prompt.trim()) setD((x) => ({ ...x, headline: o.headline || x.headline, line: o.line || x.line, button: o.phone ? `Call ${o.phone}` : x.button }));
    } catch (e) { setErr((e as Error).message || "Couldn't create images."); }
    finally { setBusy(null); }
  }

  async function choose(url: string) {
    const img = await loadImg(url);
    setHistory([{ url, w: img.width, h: img.height }]);
  }

  /** One or several of the member's own photos: the first is designed on, and a video shows them all. */
  async function ownPhotos(files: File[]) {
    setErr("");
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) { setErr("Choose photos (JPEG, PNG or WebP)."); return; }
    const pics: Pic[] = [];
    for (const file of images.slice(0, MAX_SLIDES)) {
      const bmp = await createImageBitmap(file).catch(() => null);
      if (!bmp) continue;
      const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      pics.push({ url: c.toDataURL("image/jpeg", 0.88), w: c.width, h: c.height });
    }
    if (!pics.length) { setErr("Couldn't read that photo."); return; }
    setOptions(pics.map((x) => x.url));
    setHistory([pics[0]]);
    if (images.length > MAX_SLIDES) setErr(`Used the first ${MAX_SLIDES} photos.`);
  }

  async function aiChange(mode: "enhance" | "edit") {
    if (!pic) return;
    if (mode === "edit" && !editNote.trim()) { setErr("Say what to change, e.g. make the background white."); return; }
    setErr(""); setBusy(mode);
    try {
      const r = await clientApi<{ image: string; left: number }>("/v1/business/ai-images/enhance", {
        method: "POST", body: { image: pic.url, width: pic.w, height: pic.h, mode, prompt: mode === "edit" ? editNote.trim() : undefined },
      });
      const img = await loadImg(r.image);
      setHistory((h) => [...h, { url: r.image, w: img.width, h: img.height }]);
      setAi((a) => (a ? { ...a, left: r.left } : a)); if (mode === "edit") setEditNote("");
    } catch (e) { setErr((e as Error).message || "Couldn't change the photo."); }
    finally { setBusy(null); }
  }

  function addToAd() {
    canvas.current?.toBlob((blob) => {
      if (!blob) { setErr("Couldn't make the image."); return; }
      onAdd(new File([blob], `creative-${d.fmt}-${Date.now()}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  }

  const spoken = script ?? [d.headline, d.line, d.button].map((x) => x.trim().replace(/[.!?]+$/, "")).filter(Boolean).join(". ").slice(0, 300);
  // The pictures or words changed: the video on screen no longer matches them.
  useEffect(() => { setVideo(null); }, [pic, d, speak, speaker, script]);

  /** Every picture in turn (the headline first, then the line, the call button last), turned into an MP4. */
  async function makeVideo() {
    if (!pic) return;
    setErr(""); setBusy("video"); setVideo(null);
    try {
      const format = d.fmt === "story" ? "story" : "square";
      const layout: Lay = d.layout === "photo" ? "bottom" : d.layout;
      // In the order chosen, with the one on screen as it looks now (it may have been edited).
      const pics = options.length ? options.map((u) => (u === history[0]?.url ? pic.url : u)) : [pic.url];
      const n = slideCount(pics.length);
      const slides = await Promise.all(Array.from({ length: n }, async (_, i) => {
        const w: Partial<Design> = i === 0 ? { line: "", button: "" } : i < n - 1 ? { button: "" } : {};
        const c = document.createElement("canvas");
        draw(c, await loadImg(pics[i % pics.length]), { ...d, ...w, fmt: format, layout, lift: format === "story" ? 0.18 : 0 }, font);
        return c.toDataURL("image/jpeg", 0.82);
      }));
      const made = await clientApi<{ mediaId: string }>("/v1/media/slideshow", { method: "POST", body: { slides, format, ...(speak && spoken.trim() ? { voice: spoken.trim(), speaker } : {}) } });
      // The new video is prepared in the background; wait until it can be played.
      for (let i = 0; i < 90; i++) {
        const m = await clientApi<Media>(`/v1/media/${made.mediaId}`);
        if (m.status === "failed") break;
        if (m.status === "ready" && m.urls?.mp4) { setVideo({ id: made.mediaId, url: m.urls.mp4, media: m }); return; }
        await new Promise((r) => setTimeout(r, 2000));
      }
      setErr("The video is taking too long. Look for it under “Your uploads” in a few minutes.");
    } catch (e) { setErr((e as Error).message || "Couldn't make the video."); }
    finally { setBusy(null); }
  }

  function addVideo() {
    if (!video) return;
    const why = onVideo?.({ mediaId: video.id, name: "Your ad video", progress: 100, status: "ready", media: video.media });
    setErr(why || "");
  }

  const aiOff = ai && !ai.available;
  return (
    <div className="cs card" style={{ boxShadow: "none" }}>
      <div className="cs-head">
        <div><b>{videoOnly ? "🎬 Create a video" : "🎨 Create a creative"}</b><span className="small muted"> · picture, design and text, ready to run{ai?.available ? ` · ${ai.left} of ${ai.perDay} AI images left today` : ""}</span></div>
        <button type="button" className="btn btn-g sm" onClick={onClose}>Close</button>
      </div>

      {!pic ? (
        <div className="cs-pick">
          <div className="row" style={{ gap: 6, marginBottom: 10 }}>
            <button type="button" className={`btn sm ${src === "ai" ? "btn-ai" : "btn-g"}`} onClick={() => setSrc("ai")}>✨ Make with AI</button>
            <button type="button" className={`btn sm ${src === "photo" ? "btn-ai" : "btn-g"}`} onClick={() => setSrc("photo")}>🖼 Use my photo</button>
          </div>
          {src === "ai" ? (
            aiOff ? <p className="small muted">AI images are switched off right now. Use your own photo instead.</p> : (
              <>
                <textarea rows={2} value={prompt} maxLength={1000} onChange={(e) => setPrompt(e.target.value)}
                  placeholder={`Describe the picture, e.g. "a modern office team reviewing dashboards, bright and professional". Empty = from your headline${biz ? " and business" : ""}.`} />
                <button type="button" className="btn btn-ai sm" style={{ marginTop: 8 }} disabled={!!busy || (ai?.left ?? 1) <= 0} onClick={generate}>
                  {busy === "gen" ? "Creating… (about 10 seconds)" : "Create 3 pictures"}
                </button>
                {ai && ai.left <= 0 ? <p className="small muted" role="status" style={{ marginTop: 6 }}>You've used all {ai.perDay} AI images for today. More are available from 5:30 am. Until then, choose “Use my photo”.</p> : null}
                {options.length ? <p className="small muted" style={{ marginTop: 8 }}>Pick one. You can change the words, colours and layout in the next step.</p> : null}
                {options.length ? (
                  <div className="cs-opts">
                    {options.map((u, i) => <button key={u.slice(-40)} type="button" onClick={() => choose(u)} title="Use this picture"><img src={previews[i] ?? u} alt="AI-made option" style={{ aspectRatio: `${FORMATS.find((f) => f.id === d.fmt)!.w} / ${FORMATS.find((f) => f.id === d.fmt)!.h}` }} /><span style={{ top: 8, bottom: "auto" }}>Use this</span></button>)}
                  </div>
                ) : null}
              </>
            )
          ) : (
            <>
              <input ref={fileRef} type="file" accept="image/*" multiple={!!onVideo} hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length) void ownPhotos(f); }} />
              <button type="button" className="btn btn-o sm" onClick={() => fileRef.current?.click()}>{onVideo ? "Choose photos" : "Choose a photo"}</button>
              <p className="small muted" style={{ marginTop: 6 }}>{onVideo ? `Pick up to ${MAX_SLIDES} at once: the video shows each of them. ` : ""}You can enhance or change them with AI in the next step.</p>
            </>
          )}
        </div>
      ) : (
        <div className="cs-body">
          <div className="cs-preview">
            <canvas ref={canvas} />
            {/* The other pictures stay one tap away; the text and design carry over. */}
            {options.length > 1 ? (
              <div className="row" style={{ gap: 8, marginTop: 8 }} role="group" aria-label="Other pictures">
                {options.map((u, i) => {
                  const on = history[0]?.url === u;
                  return (
                    <button key={u.slice(-40)} type="button" aria-pressed={on} aria-label={`Picture ${i + 1}`} disabled={!!busy} onClick={() => { if (!on) void choose(u); }}
                      style={{ padding: 0, width: 64, height: 64, borderRadius: 10, overflow: "hidden", cursor: "pointer", border: on ? "3px solid var(--vio)" : "1px solid var(--line)" }}>
                      <img src={u} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }}>
              <button type="button" className="btn btn-g sm" onClick={() => setHistory([])}>Change picture</button>
              {history.length > 1 ? <button type="button" className="btn btn-g sm" onClick={() => setHistory((h) => h.slice(0, -1))}>↶ Undo AI change</button> : null}
            </div>
          </div>

          <div className="cs-controls">
            <div className="cs-group"><span>Format</span>
              <div className="cs-chips">{FORMATS.map((f) => <button key={f.id} type="button" className={d.fmt === f.id ? "on" : ""} onClick={() => set({ fmt: f.id })} title={f.sub}>{f.label}</button>)}</div>
            </div>
            <div className="cs-group"><span>Layout</span>
              <div className="cs-chips">{LAYOUTS.map((l) => <button key={l.id} type="button" className={d.layout === l.id ? "on" : ""} onClick={() => set({ layout: l.id })}>{l.label}</button>)}</div>
            </div>
            <div className="cs-group"><span>Colours</span>
              <div className="cs-chips">{STYLES.map((s) => <button key={s.id} type="button" className={d.style === s.id ? "on" : ""} onClick={() => set({ style: s.id })}>{s.label}</button>)}</div>
            </div>
            {d.layout !== "photo" ? (
              <>
                <div className="field"><label>Headline on the image</label><input value={d.headline} maxLength={70} onChange={(e) => set({ headline: e.target.value })} placeholder="e.g. Secure your business IT" /></div>
                <div className="field"><label>Line under it (optional)</label><input value={d.line} maxLength={120} onChange={(e) => set({ line: e.target.value })} /></div>
                <div className="bf-grid">
                  <div className="field"><label>Button</label><input value={d.button} maxLength={24} onChange={(e) => set({ button: e.target.value })} placeholder="Enquire now" /></div>
                  <div className="field"><label>Brand name</label><input value={d.brand} maxLength={40} onChange={(e) => set({ brand: e.target.value })} /></div>
                </div>
              </>
            ) : null}
            <div className="field"><label>Picture position</label><input type="range" min={0} max={100} value={d.focus} onChange={(e) => set({ focus: Number(e.target.value) })} /></div>

            {!aiOff ? (
              <div className="cs-ai">
                <b className="small">✨ Edit the picture with AI</b>
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  <input value={editNote} maxLength={300} onChange={(e) => setEditNote(e.target.value)} placeholder="e.g. make the background plain white, add warm evening light" />
                  <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={() => aiChange("edit")}>{busy === "edit" ? "Editing…" : "Apply"}</button>
                </div>
                <button type="button" className="btn btn-g sm" style={{ marginTop: 6 }} disabled={!!busy} onClick={() => aiChange("enhance")}>{busy === "enhance" ? "Enhancing…" : "Enhance light, colour and sharpness"}</button>
                <p className="small muted" style={{ margin: "6px 0 0" }}>AI redraws the picture, so small details can change. Undo if you don&apos;t like it.</p>
              </div>
            ) : null}

            {videoOnly ? null : <button type="button" className="btn btn-ai" onClick={addToAd}>Add to ad</button>}

            {onVideo ? (
              <div className="cs-ai">
                <b className="small">🎬 Video</b>
                <p className="small muted" style={{ margin: "4px 0 6px" }}>About {videoLength(options.length)} seconds{speak ? " or a little more" : ""}, showing {options.length > 1 ? `your ${Math.min(options.length, MAX_SLIDES)} pictures` : "your picture"}: the headline first, the button at the end. {d.fmt === "story" ? "Full-screen, for Shorts, Reels and Stories." : "Square. Choose “Story 9:16” above for Shorts and Reels."}</p>
                <label className="row small" style={{ gap: 6, marginBottom: 6 }}><input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} /> <b>AI voice-over</b><span className="muted">(English)</span></label>
                {speak ? (
                  <div style={{ marginBottom: 8 }}>
                    <textarea rows={3} maxLength={300} autoComplete="off" aria-label="Words to be spoken" value={spoken} onChange={(e) => setScript(e.target.value)} placeholder="What should the voice say?" />
                    <div className="cs-chips" style={{ marginTop: 6 }}>
                      {(["female", "male"] as const).map((v) => <button key={v} type="button" className={speaker === v ? "on" : ""} onClick={() => setSpeaker(v)}>{v === "female" ? "Woman" : "Man"}</button>)}
                      {script !== null ? <button type="button" onClick={() => setScript(null)}>Use the words on the image</button> : null}
                    </div>
                  </div>
                ) : null}
                <button type="button" className={`btn sm ${videoOnly ? "btn-ai" : "btn-o"}`} disabled={!!busy} onClick={makeVideo}>{busy === "video" ? "Making your video… (about 30 seconds)" : video ? "Make it again" : "Make a video"}</button>
                {video ? (
                  <>
                    {/* With a voice-over it waits for a tap, so it can be heard. */}
                    <video src={video.url} controls autoPlay={!speak} muted={!speak} loop playsInline style={{ width: "100%", maxHeight: 420, marginTop: 8, borderRadius: 10, background: "#000" }} />
                    <button type="button" className="btn btn-ai sm" style={{ marginTop: 6 }} onClick={addVideo}>Add video to ad</button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      )}
      {err ? <p className="error small" style={{ margin: "8px 16px 14px" }}>{err}</p> : null}
    </div>
  );
}
