"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";
import { BrochureView, type BrochureData, type BrochureBiz, type BrochureListingCard } from "./BrochureView";
import type { Media, PublicBusinessListing } from "@/lib/types";

const THEMES: [BrochureData["theme"], string][] = [["brand", "Brand"], ["midnight", "Midnight"], ["light", "Classic"]];

/**
 * My Business → Brochure: AI writes a brochure and landing page from the
 * business's overview, live listings and photos; the owner edits, picks a
 * look and publishes it to the public business page (and as a PDF).
 */
export function BrochureTab({ businessId }: { businessId: string }) {
  const [b, setB] = useState<BrochureData | null>(null);
  const [counts, setCounts] = useState<{ listings: number; photos: number } | null>(null);
  const [biz, setBiz] = useState<BrochureBiz | null>(null);
  const [listings, setListings] = useState<BrochureListingCard[]>([]);
  const [draft, setDraft] = useState<BrochureData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    clientApi<{ brochure: BrochureData | null; listings: number; photos: number }>(`/v1/business/${businessId}/brochure`)
      .then((r) => { setB(r.brochure); setCounts({ listings: r.listings, photos: r.photos }); }).catch((e) => setErr((e as Error).message));
    clientApi<{ id: string; name: string; city: string | null; address: string | null; website: string | null; foundedYear: number | null; media: Media[]; recommendations: { industry: { label: string } } }>(`/v1/business/${businessId}`)
      .then((x) => setBiz({ id: x.id, name: x.name, industryLabel: x.recommendations.industry.label, city: x.city, address: x.address, website: x.website, foundedYear: x.foundedYear, media: x.media })).catch(() => {});
    clientApi<{ items: PublicBusinessListing[] }>(`/v1/business/public-listings?businessId=${businessId}&limit=24`)
      .then((r) => setListings(r.items.map((l) => ({ id: l.id, name: l.name, summary: l.summary, cover: l.cover })))).catch(() => {});
  }, [businessId]);

  async function generate() {
    if (b && !window.confirm("Rewrite the brochure with AI? Your text edits will be replaced; the look and published state stay.")) return;
    setBusy("generate"); setErr(""); setNote("");
    try {
      const r = await clientApi<BrochureData>(`/v1/business/${businessId}/brochure/generate`, { method: "POST" });
      setB(r); setDraft(null);
      setNote(r.source === "claude" ? "Written by AI from your overview and listings. Check it, then publish." : "AI is off right now, so this is a plain version from your overview. Edit it, then publish.");
    } catch (e) { setErr((e as Error).message || "Couldn't create the brochure."); }
    finally { setBusy(null); }
  }

  async function save(patch: Partial<BrochureData>, label: string) {
    setBusy(label); setErr(""); setNote("");
    try { const r = await clientApi<BrochureData>(`/v1/business/${businessId}/brochure`, { method: "PATCH", body: patch }); setB(r); return r; }
    catch (e) { setErr((e as Error).message || "Couldn't save."); return null; }
    finally { setBusy(null); }
  }

  if (!counts) return <div className="card pad">{err ? <p className="error small">{err}</p> : <p className="small muted">Loading…</p>}</div>;

  if (!b) {
    return (
      <div className="card bf">
        <div className="bf-head"><div>
          <h2>Brochure &amp; landing page</h2>
          <p>AI turns your overview, listings and photos into a polished one-page brochure. Share it as a landing page, download it as a PDF, and offer it from a View Brochure button on your business page.</p>
        </div></div>
        <div className="bf-body">
          <div className="row" style={{ gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
            <span className="pill">📝 Your overview</span>
            <span className="pill">🛍 {counts.listings} live listing{counts.listings === 1 ? "" : "s"}</span>
            <span className="pill">🖼 {counts.photos} photo{counts.photos === 1 ? "" : "s"}</span>
          </div>
          {counts.photos === 0 ? <p className="small muted">Tip: add a few photos in Edit first. The first one becomes the brochure&apos;s cover.</p> : null}
          <button type="button" className="btn btn-ai" disabled={!!busy} onClick={generate}>{busy ? "Writing your brochure…" : "✨ Create my brochure"}</button>
          {err ? <p className="error small" style={{ marginTop: 8 }}>{err}</p> : null}
        </div>
      </div>
    );
  }

  const d = draft;
  const set = (patch: Partial<BrochureData>) => setDraft((x) => (x ? { ...x, ...patch } : x));
  const view = d ?? b;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="card pad">
        <div className="spread" style={{ gap: 10, flexWrap: "wrap" }}>
          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <b style={{ fontSize: 17 }}>Brochure &amp; landing page</b>
            <span className="pill" style={b.published ? { background: "rgba(18,183,106,.12)", color: "var(--grn)" } : undefined}>{b.published ? "● Live on your page" : "Draft"}</span>
          </div>
          <div className="bro-tools">
            <button type="button" className={`btn sm ${b.published ? "btn-o" : "btn-ai"}`} disabled={!!busy || !!d}
              onClick={() => save({ published: !b.published }, "publish").then((r) => r && setNote(r.published ? "Published. Buyers can now open it with View Brochure on your business page." : "Unpublished. Only you can see it."))}>
              {busy === "publish" ? "…" : b.published ? "Unpublish" : "Publish"}
            </button>
            <Link href={`/business/${businessId}/brochure`} target="_blank" className="btn btn-o sm">Open landing page ↗</Link>
            <a href={`/business/${businessId}/brochure?print=1`} target="_blank" rel="noreferrer" className="btn btn-o sm">⬇ PDF</a>
          </div>
        </div>
        <div className="spread" style={{ gap: 10, flexWrap: "wrap", marginTop: 12 }}>
          <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span className="small muted">Look:</span>
            {THEMES.map(([t, label]) => (
              <button key={t} type="button" className={`btn sm ${view.theme === t ? "btn-ai" : "btn-g"}`} disabled={!!busy}
                onClick={() => (d ? set({ theme: t }) : save({ theme: t }, "theme"))}>{label}</button>
            ))}
          </div>
          <div className="bro-tools">
            {d ? (
              <>
                <button type="button" className="btn btn-g sm" onClick={() => setDraft(null)}>Cancel</button>
                <button type="button" className="btn btn-ai sm" disabled={!!busy} onClick={() => save(d, "save").then((r) => r && (setDraft(null), setNote("Saved.")))}>{busy === "save" ? "Saving…" : "Save changes"}</button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={() => setDraft(JSON.parse(JSON.stringify(b)))}>✏️ Edit text</button>
                <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={generate}>{busy === "generate" ? "Rewriting…" : "✨ Rewrite with AI"}</button>
              </>
            )}
          </div>
        </div>
        {note ? <p className="small" style={{ marginTop: 10, color: "var(--grn)" }}>{note}</p> : null}
        {err ? <p className="error small" style={{ marginTop: 10 }}>{err}</p> : null}
        {!b.published && !d ? <p className="small muted" style={{ marginTop: 10 }}>Not public yet. Publish it to add a View Brochure button to your business page.</p> : null}
      </div>

      {d ? (
        <div className="card pad bro-edit col" style={{ gap: 12 }}>
          <div className="bf-grid">
            <div className="field"><label>Headline</label><input value={d.headline} maxLength={90} onChange={(e) => set({ headline: e.target.value })} /></div>
            <div className="field"><label>Tagline</label><input value={d.tagline} maxLength={160} onChange={(e) => set({ tagline: e.target.value })} /></div>
          </div>
          <div className="field"><label>About</label><textarea rows={5} value={d.about} maxLength={900} onChange={(e) => set({ about: e.target.value })} /></div>
          <div className="field"><label>Vision</label><textarea rows={2} value={d.vision ?? ""} maxLength={400} onChange={(e) => set({ vision: e.target.value })} placeholder="Where the business is heading, in a sentence or two" /></div>
          <div className="field"><label>Capabilities (one per line, up to 10)</label>
            <textarea rows={4} value={(d.capabilities ?? []).join("\n")} onChange={(e) => set({ capabilities: e.target.value.split("\n").slice(0, 10) })} /></div>
          <Pairs label="Our approach (steps)" items={d.approach ?? []} max={5} onChange={(approach) => set({ approach })} />
          <div className="field"><label>Highlights (one per line, up to 6)</label>
            <textarea rows={3} value={d.highlights.join("\n")} onChange={(e) => set({ highlights: e.target.value.split("\n").slice(0, 6) })} /></div>
          <Pairs label="What we offer" items={d.offerings} max={6} withListing listings={listings}
            onChange={(offerings) => set({ offerings })} />
          <Pairs label="Why choose us" items={d.whyUs} max={6} onChange={(whyUs) => set({ whyUs })} />
          <div className="bf-grid">
            <div className="field"><label>Call to action</label><input value={d.cta.title} maxLength={80} onChange={(e) => set({ cta: { ...d.cta, title: e.target.value } })} /></div>
            <div className="field"><label>Call to action text</label><input value={d.cta.text} maxLength={260} onChange={(e) => set({ cta: { ...d.cta, text: e.target.value } })} /></div>
          </div>
        </div>
      ) : null}

      {biz ? <BrochureView b={view} biz={biz} listings={listings} enquireHref={`/business/${businessId}#enquire`} /> : null}
    </div>
  );
}

function Pairs<T extends { title: string; text: string; listingId?: string }>({ label, items, max, onChange, withListing, listings = [] }: {
  label: string; items: T[]; max: number; onChange: (items: T[]) => void; withListing?: boolean; listings?: BrochureListingCard[];
}) {
  const upd = (i: number, patch: Partial<T>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div>
      <label className="small" style={{ fontWeight: 700, display: "block", marginBottom: 6 }}>{label}</label>
      <div className="col" style={{ gap: 8 }}>
        {items.map((it, i) => (
          <div key={i} className="bro-edit-row">
            <input value={it.title} maxLength={80} placeholder="Title" onChange={(e) => upd(i, { title: e.target.value } as Partial<T>)} />
            <div className="col" style={{ gap: 6 }}>
              <input value={it.text} maxLength={260} placeholder="One line" onChange={(e) => upd(i, { text: e.target.value } as Partial<T>)} />
              {withListing && listings.length ? (
                <select value={it.listingId ?? ""} onChange={(e) => upd(i, { listingId: e.target.value || undefined } as Partial<T>)}>
                  <option value="">No linked listing</option>
                  {listings.map((l) => <option key={l.id} value={l.id}>Links to: {l.name}</option>)}
                </select>
              ) : null}
            </div>
            <button type="button" className="btn btn-g sm" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
          </div>
        ))}
      </div>
      {items.length < max ? <button type="button" className="btn btn-o sm" style={{ marginTop: 8 }} onClick={() => onChange([...items, { title: "", text: "" } as T])}>+ Add</button> : null}
    </div>
  );
}
