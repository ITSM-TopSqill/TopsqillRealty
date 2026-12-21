"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import type { Media } from "@/lib/types";

/** A saved business, to edit instead of creating a new one. */
export type ExistingBusiness = {
  id: string; name: string; industryId: string; description: string | null; products: string | null; targetSegments: string | null;
  geographicMarkets: string | null; acquisitionGoals: string | null; city: string | null; address: string | null; website: string | null;
  registrationNo: string | null; foundedYear: number | null; socialLinks: string[]; media: Media[];
};
const asItem = (m: Media): UploadedItem => ({ mediaId: m.id, name: m.label ?? "file", progress: 100, status: "ready", media: m, category: m.kind === "document" ? "brochure" : undefined });

type Industry = { id: string; label: string; sector: string };
type Draft = {
  name: string; industryId: string; businessModel?: string; description?: string; products?: string;
  targetSegments?: string; geographicMarkets?: string; acquisitionGoals?: string;
  city?: string; address?: string; website?: string; registrationNo?: string; foundedYear?: number; socialLinks?: string[];
  industryGuess: { id: string; label: string; confidence: "low" | "medium" | "high" };
};

const SECTOR_LABEL: Record<string, string> = {
  realty: "Real estate", property: "Property & infrastructure", ecommerce: "E-commerce & retail", education: "Education & training",
  healthcare: "Healthcare & wellness", finance: "Financial services", automotive: "Automotive & transportation",
  hospitality: "Hospitality, food & travel", technology: "Technology & digital services", b2b: "B2B & professional services",
  entertainment: "Entertainment & lifestyle", home_services: "Home & local services", other: "Other",
};

/**
 * AI Business Discovery Engine (Section 3): describe the business in plain
 * words, review the AI's industry guess and extracted fields, edit anything,
 * then save. Nothing is written until the member submits the reviewed form.
 */
export function NewBusiness({ business }: { business?: ExistingBusiness } = {}) {
  const router = useRouter();
  const b = business;
  const [groups, setGroups] = useState<{ sector: string; industries: Industry[] }[]>([]);
  const [description, setDescription] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Draft>(b ? {
    name: b.name, industryId: b.industryId, description: b.description ?? undefined, products: b.products ?? undefined,
    targetSegments: b.targetSegments ?? undefined, geographicMarkets: b.geographicMarkets ?? undefined, acquisitionGoals: b.acquisitionGoals ?? undefined,
    city: b.city ?? undefined, address: b.address ?? undefined, website: b.website ?? undefined, registrationNo: b.registrationNo ?? undefined,
    foundedYear: b.foundedYear ?? undefined, industryGuess: { id: "", label: "", confidence: "low" },
  } : { name: "", industryId: "", industryGuess: { id: "", label: "", confidence: "low" } });
  const [aiOpen, setAiOpen] = useState(false);
  const [photoAsk, setPhotoAsk] = useState(0);
  const [incoming, setIncoming] = useState<{ id: number; files: File[] } | undefined>();
  const [gallery, setGallery] = useState<UploadedItem[]>(() => (b?.media ?? []).filter((m) => m.kind !== "document").map(asItem));
  const [brochure, setBrochure] = useState<UploadedItem[]>(() => (b?.media ?? []).filter((m) => m.kind === "document").map(asItem));
  const [socialLinksText, setSocialLinksText] = useState((b?.socialLinks ?? []).join("\n"));

  useEffect(() => {
    clientApi<{ sector: string; industries: Industry[] }[]>("/v1/business/industries").then(setGroups).catch(() => setGroups([]));
  }, []);


  const industry = groups.flatMap((g) => g.industries).find((i) => i.id === form.industryId);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function draft() {
    if (!description.trim()) return;
    setError(""); setDrafting(true);
    try {
      const d = await clientApi<Draft>("/v1/business/describe", { method: "POST", body: { description } });
      // AI fills what it found; anything already typed and not mentioned stays.
      setForm((f) => {
        const next = { ...f } as Draft;
        for (const [k, v] of Object.entries(d)) if (v !== undefined && v !== null && v !== "") (next as Record<string, unknown>)[k] = v;
        return next;
      });
      setAiOpen(false);
      setPhotoAsk((n) => n + 1);
    } catch (e) { setError((e as Error).message || "Couldn't read that. Try rephrasing."); }
    finally { setDrafting(false); }
  }

  async function save() {
    setError("");
    if (!form.name.trim()) { setError("Give the business a name."); return; }
    if (!form.industryId) { setError("Pick an industry."); return; }
    setSaving(true);
    try {
      const mediaIds = [...gallery, ...brochure].filter((m) => m.status === "ready").map((m) => m.mediaId);
      const socialLinks = socialLinksText.split("\n").map((s) => s.trim()).filter(Boolean);
      const { industryGuess: _guess, ...fields } = form;
      if (b) {
        await clientApi(`/v1/business/${b.id}`, { method: "PATCH", body: { ...fields, mediaIds, socialLinks } });
        router.push(`/my-business/${b.id}`);
        router.refresh();
        return;
      }
      const created = await clientApi<{ id: string }>("/v1/business", { method: "POST", body: { ...fields, mediaIds, socialLinks } });
      router.push(`/my-business/${created.id}`);
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setSaving(false); }
  }

  const uploading = [...gallery, ...brochure].some((m) => m.status === "uploading" || m.status === "processing");

  return (
    <div className="card bf">
      <div className="bf-head">
        <div>
          <h2>{b ? "Business details" : "Your business"}</h2>
          <p>{b ? "Changes show on your public page as soon as you save." : "Fill in the details yourself, or describe the business and let AI fill the form for you. Nothing is saved until you click Save."}</p>
        </div>
        {!b ? (
          <button type="button" className="btn btn-ai" onClick={() => setAiOpen((o) => !o)} aria-expanded={aiOpen} style={{ flex: "none" }}>
            {aiOpen ? "Close AI" : "✨ Fill with AI"}
          </button>
        ) : null}
      </div>

      <div className="bf-body">
        {aiOpen ? (
          <div className="bf-ai">
            <div className="field">
              <label htmlFor="description">Describe the business in a sentence or two</label>
              <textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={1500} autoFocus
                placeholder="e.g. We manufacture premium modular furniture in Pune and want orders from homeowners, architects and interior designers." />
            </div>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button type="button" className="btn btn-ai" disabled={drafting || !description.trim()} onClick={draft}>{drafting ? "Reading…" : "Fill the form"}</button>
              <button type="button" className="btn btn-g" onClick={() => setAiOpen(false)}>Cancel</button>
            </div>
          </div>
        ) : null}

        {form.industryGuess.id ? (
          <p className="bf-ai-note">
            ✨ AI read this as <b>{form.industryGuess.label}</b> ({form.industryGuess.confidence} confidence). Check the details below and fix anything before saving.
          </p>
        ) : null}

        <section className="bf-sec">
          <div className="bf-sec-h"><span className="bf-num">1</span><div><h3>Basics</h3><p>What the business is called and what it does.</p></div></div>
          <div className="col" style={{ gap: 14 }}>
            <div className="bf-grid">
              <div className="field">
                <label htmlFor="biz-name">Business name</label>
                <input id="biz-name" value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={160} placeholder="e.g. Sharma Modular Furniture" />
              </div>
              <div className="field">
                <label htmlFor="biz-industry">Industry</label>
                <select id="biz-industry" value={form.industryId} onChange={(e) => set("industryId", e.target.value)}>
                  <option value="">Pick one…</option>
                  {groups.map((g) => (
                    <optgroup key={g.sector} label={SECTOR_LABEL[g.sector] ?? g.sector}>
                      {g.industries.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="biz-description">About the business</label>
              <textarea id="biz-description" rows={3} value={form.description ?? ""} onChange={(e) => set("description", e.target.value)} maxLength={2000}
                placeholder="A fuller description shown on your public page, below the headline." />
            </div>
            <div className="bf-grid">
              <div className="field">
                <label htmlFor="biz-products">What you sell / offer</label>
                <textarea id="biz-products" rows={2} value={form.products ?? ""} onChange={(e) => set("products", e.target.value)} maxLength={2000} placeholder="e.g. Wardrobes, modular kitchens, TV units" />
              </div>
              <div className="field">
                <label htmlFor="biz-segments">Who you&apos;re targeting</label>
                <textarea id="biz-segments" rows={2} value={form.targetSegments ?? ""} onChange={(e) => set("targetSegments", e.target.value)} maxLength={1000} placeholder="e.g. New homeowners, architects" />
              </div>
            </div>
          </div>
        </section>

        <section className="bf-sec">
          <div className="bf-sec-h"><span className="bf-num">2</span><div><h3>Photos &amp; videos</h3><p>The first photo is the cover at the top of your public page.</p></div></div>
          <MediaUploader items={gallery} onChange={setGallery} max={11} coverFirst accept="image/*,video/*" incoming={incoming}
            title="Add photos and videos" hint="Drag files here or click to choose. Up to 11." />
          <PhotoSuggestions name={form.name} industryId={form.industryId} industryLabel={industry?.label} sector={industry?.sector}
            products={form.products} about={form.description} ask={photoAsk} room={11 - gallery.length}
            onPick={(files) => setIncoming((x) => ({ id: (x?.id ?? 0) + 1, files }))}
            present={gallery.map((m) => m.name)} onRemove={(file) => setGallery((g) => g.filter((m) => m.name !== file))} />
        </section>

        <section className="bf-sec">
          <div className="bf-sec-h"><span className="bf-num">3</span><div><h3>Location &amp; reach</h3><p>Where you are and where your customers are.</p></div></div>
          <div className="col" style={{ gap: 14 }}>
            <div className="bf-grid">
              <div className="field">
                <label htmlFor="biz-city">City</label>
                <input id="biz-city" value={form.city ?? ""} onChange={(e) => set("city", e.target.value)} maxLength={120} placeholder="e.g. Mumbai" />
              </div>
              <div className="field">
                <label htmlFor="biz-address">Address</label>
                <input id="biz-address" value={form.address ?? ""} onChange={(e) => set("address", e.target.value)} maxLength={300} placeholder="Street, area" />
              </div>
            </div>
            <div className="bf-grid">
              <div className="field">
                <label htmlFor="biz-geo">Where you sell / serve</label>
                <input id="biz-geo" value={form.geographicMarkets ?? ""} onChange={(e) => set("geographicMarkets", e.target.value)} maxLength={500} placeholder="e.g. Mumbai, Thane, Navi Mumbai" />
              </div>
              <div className="field">
                <label htmlFor="biz-goal">Customer goal</label>
                <input id="biz-goal" value={form.acquisitionGoals ?? ""} onChange={(e) => set("acquisitionGoals", e.target.value)} maxLength={1000} placeholder="e.g. 30 enquiries a month" />
              </div>
            </div>
          </div>
        </section>

        <section className="bf-sec">
          <div className="bf-sec-h"><span className="bf-num">4</span><div><h3>Trust &amp; extras</h3><p>Shown as-is on your public page; not independently verified.</p></div></div>
          <div className="col" style={{ gap: 14 }}>
            <div className="bf-grid">
              <div className="field">
                <label htmlFor="biz-website">Website</label>
                <input id="biz-website" type="url" value={form.website ?? ""} onChange={(e) => set("website", e.target.value)} maxLength={300} placeholder="https://…" />
              </div>
              <div className="field">
                <label htmlFor="biz-reg">GST / registration no.</label>
                <input id="biz-reg" value={form.registrationNo ?? ""} onChange={(e) => set("registrationNo", e.target.value)} maxLength={80} />
              </div>
            </div>
            <div className="bf-grid">
              <div className="field">
                <label htmlFor="biz-founded">Founded year</label>
                <input id="biz-founded" type="number" value={form.foundedYear ?? ""} onChange={(e) => set("foundedYear", e.target.value ? Number(e.target.value) : undefined)} min={1800} max={new Date().getFullYear()} placeholder="e.g. 2015" />
              </div>
              <div className="field">
                <label htmlFor="biz-social">Social links</label>
                <textarea id="biz-social" rows={2} value={socialLinksText} onChange={(e) => setSocialLinksText(e.target.value)} placeholder={"One per line, e.g.\nhttps://instagram.com/yourbusiness"} />
              </div>
            </div>
            <div className="field">
              <label>Brochure (PDF, optional)</label>
              <MediaUploader items={brochure} onChange={setBrochure} max={1} accept="application/pdf" category="brochure" compact
                icon="📄" title="Add a brochure" hint="A menu, catalogue or portfolio visitors can download." />
            </div>
          </div>
        </section>
      </div>

      <div className="bf-bar">
        <span className="small" style={{ color: error ? "var(--red)" : "var(--ink3)" }}>
          {error || (uploading ? "Waiting for uploads to finish…" : b ? "" : "You can change everything later.")}
        </span>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-g" onClick={() => router.push(b ? `/my-business/${b.id}` : "/my-business")}>Cancel</button>
          <button type="button" className="btn btn-ai" disabled={saving || uploading} onClick={save}>{saving ? "Saving…" : b ? "Save changes" : "Save business"}</button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ photo suggestions ------------------------------ */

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

function PhotoSuggestions({ name, industryId, industryLabel, sector, products, about, ask, room, onPick, present, onRemove }: {
  name: string; industryId: string; industryLabel?: string; sector?: string; products?: string; about?: string;
  /** Bumped when AI fills the form, to fetch fresh suggestions. */
  ask: number; room: number; onPick: (files: File[]) => void;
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

  const line = (industryLabel && industryId !== "other" ? industryLabel : products?.split(/[,.\n]/)[0]?.trim()) || "Now on Topsqill";
  const emoji = SECTOR_EMOJI[sector ?? "other"] ?? "✨";
  const covers = useMemo(() => {
    if (typeof document === "undefined") return [];
    return COVER_STYLES.map((st) => ({ key: `cover-${st.name}`, name: st.name, url: drawCover(st, name.trim(), line, emoji).toDataURL("image/jpeg", 0.9) }));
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
      {ai?.available ? (
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
          <div className="bf-sugg-h">
            <span>✨ AI images <span style={{ fontWeight: 400, color: "var(--ink3)" }}>· {ai.left} of {ai.perDay} left today</span></span>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className={`chip${aiMode === "describe" ? " on" : ""}`} onClick={() => setAiMode("describe")}>Create from a description</button>
              <button type="button" className={`chip${aiMode === "enhance" ? " on" : ""}`} onClick={() => setAiMode("enhance")}>Enhance my photo</button>
            </div>
          </div>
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
          {aiImgs.length ? <p className="small" style={{ marginTop: 8, color: "var(--ink3)" }}>AI-generated, not photos of your business. Pick ones that honestly show what you offer.</p> : null}
        </div>
      ) : null}
      {err ? <p className="error small" style={{ marginTop: 8 }}>{err}</p> : null}
      {room <= 0 ? <p className="small muted" style={{ marginTop: 8 }}>You&apos;ve reached 11 photos. Remove one to add another.</p> : null}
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
  );
}
