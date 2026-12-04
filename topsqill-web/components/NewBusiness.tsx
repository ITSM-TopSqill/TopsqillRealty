"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { MediaSources } from "./MediaSources";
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
  const [reviewing, setReviewing] = useState(!!b);
  const [gallery, setGallery] = useState<UploadedItem[]>(() => (b?.media ?? []).filter((m) => m.kind !== "document").map(asItem));
  const [brochure, setBrochure] = useState<UploadedItem[]>(() => (b?.media ?? []).filter((m) => m.kind === "document").map(asItem));
  const [socialLinksText, setSocialLinksText] = useState((b?.socialLinks ?? []).join("\n"));

  useEffect(() => {
    clientApi<{ sector: string; industries: Industry[] }[]>("/v1/business/industries").then(setGroups).catch(() => setGroups([]));
  }, []);

  async function draft() {
    if (!description.trim()) return;
    setError(""); setDrafting(true);
    try {
      const d = await clientApi<Draft>("/v1/business/describe", { method: "POST", body: { description } });
      setForm(d);
      setReviewing(true);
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

  if (!reviewing) {
    return (
      <div className="card pad">
        <div className="field">
          <label htmlFor="description">Describe the business in a sentence or two</label>
          <textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={1500}
            placeholder="e.g. We manufacture premium modular furniture and want orders from homeowners, architects and interior designers." />
        </div>
        {error ? <p className="error small" style={{ marginTop: 8 }}>{error}</p> : null}
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button type="button" className="btn btn-ai" disabled={drafting || !description.trim()} onClick={draft}>{drafting ? "Reading…" : "Let AI read it"}</button>
          <button type="button" className="btn btn-o" onClick={() => { setForm({ name: "", industryId: "other", industryGuess: { id: "other", label: "Other / not listed", confidence: "low" } }); setReviewing(true); }}>
            Fill it in myself
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card pad">
      {form.industryGuess.id ? (
        <p className="small muted" style={{ marginBottom: 12 }}>
          AI read this as <b>{form.industryGuess.label}</b> ({form.industryGuess.confidence} confidence). Review and fix anything below before saving.
        </p>
      ) : null}
      {error ? <p className="error small" style={{ marginBottom: 8 }}>{error}</p> : null}

      <div className="col" style={{ gap: 14 }}>
        <div className="field">
          <label>Photos & videos</label>
          <MediaSources room={11 - gallery.length} have={gallery.map((m) => m.mediaId)}
            onAdd={(added) => setGallery((prev) => [...prev, ...added.filter((a) => !prev.some((x) => x.mediaId === a.mediaId))].slice(0, 11))} />
          <MediaUploader items={gallery} onChange={setGallery} max={11} coverFirst accept="image/*,video/*"
            title="Add photos and videos" hint="The first photo is the cover, shown at the top of your business's public page." />
        </div>
        <div className="field">
          <label htmlFor="biz-name">Business name</label>
          <input id="biz-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} maxLength={160} />
        </div>
        <div className="field">
          <label htmlFor="biz-industry">Industry</label>
          <select id="biz-industry" value={form.industryId} onChange={(e) => setForm((f) => ({ ...f, industryId: e.target.value }))}>
            <option value="">Pick one…</option>
            {groups.map((g) => (
              <optgroup key={g.sector} label={SECTOR_LABEL[g.sector] ?? g.sector}>
                {g.industries.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="biz-description">About the business</label>
          <textarea id="biz-description" rows={3} value={form.description ?? ""} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={2000}
            placeholder="A fuller description shown on your public page, below the headline." />
        </div>
        <div className="field">
          <label htmlFor="biz-products">What you sell / offer</label>
          <textarea id="biz-products" rows={2} value={form.products ?? ""} onChange={(e) => setForm((f) => ({ ...f, products: e.target.value }))} maxLength={2000} />
        </div>
        <div className="field">
          <label htmlFor="biz-segments">Who you're targeting</label>
          <textarea id="biz-segments" rows={2} value={form.targetSegments ?? ""} onChange={(e) => setForm((f) => ({ ...f, targetSegments: e.target.value }))} maxLength={1000} />
        </div>

        <div className="g2" style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div className="field">
            <label htmlFor="biz-city">City</label>
            <input id="biz-city" value={form.city ?? ""} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} maxLength={120} placeholder="e.g. Mumbai" />
          </div>
          <div className="field">
            <label htmlFor="biz-address">Address</label>
            <input id="biz-address" value={form.address ?? ""} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} maxLength={300} placeholder="Street, area" />
          </div>
        </div>
        <div className="field">
          <label htmlFor="biz-geo">Where you sell / serve (markets)</label>
          <input id="biz-geo" value={form.geographicMarkets ?? ""} onChange={(e) => setForm((f) => ({ ...f, geographicMarkets: e.target.value }))} maxLength={500} />
        </div>
        <div className="field">
          <label htmlFor="biz-goal">Customer acquisition goal</label>
          <input id="biz-goal" value={form.acquisitionGoals ?? ""} onChange={(e) => setForm((f) => ({ ...f, acquisitionGoals: e.target.value }))} maxLength={1000} />
        </div>

        <div className="field">
          <label>Brochure (PDF, optional)</label>
          <MediaUploader items={brochure} onChange={setBrochure} max={1} accept="application/pdf" category="brochure"
            icon="📄" title="Add a brochure" hint="A menu, catalogue or portfolio visitors can download from your public page." />
        </div>

        <h3 style={{ fontSize: 15, margin: "4px 0 -4px" }}>Trust signals <span className="small muted" style={{ fontWeight: 400 }}>(shown as-is on your public page, not independently verified)</span></h3>
        <div className="g2" style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div className="field">
            <label htmlFor="biz-website">Website</label>
            <input id="biz-website" type="url" value={form.website ?? ""} onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} maxLength={300} placeholder="https://…" />
          </div>
          <div className="field">
            <label htmlFor="biz-reg">GST / registration no.</label>
            <input id="biz-reg" value={form.registrationNo ?? ""} onChange={(e) => setForm((f) => ({ ...f, registrationNo: e.target.value }))} maxLength={80} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="biz-founded">Founded year</label>
          <input id="biz-founded" type="number" value={form.foundedYear ?? ""} onChange={(e) => setForm((f) => ({ ...f, foundedYear: e.target.value ? Number(e.target.value) : undefined }))} min={1800} max={new Date().getFullYear()} style={{ maxWidth: 140 }} />
        </div>
        <div className="field">
          <label htmlFor="biz-social">Social links</label>
          <textarea id="biz-social" rows={2} value={socialLinksText} onChange={(e) => setSocialLinksText(e.target.value)} placeholder={"One per line, e.g.\nhttps://instagram.com/yourbusiness"} />
        </div>
      </div>

      <div className="row" style={{ gap: 8, marginTop: 14 }}>
        <button type="button" className="btn btn-ai" disabled={saving} onClick={save}>{saving ? "Saving…" : b ? "Save changes" : "Save business"}</button>
        <button type="button" className="btn btn-o" onClick={() => (b ? router.push(`/my-business/${b.id}`) : setReviewing(false))}>{b ? "Cancel" : "Back"}</button>
      </div>
    </div>
  );
}
