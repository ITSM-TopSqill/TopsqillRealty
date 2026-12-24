"use client";

import { BusinessLocations, locationRow, isBlank, MAX_LOCATIONS, type BusinessLocation, type LocationRow } from "./BusinessLocations";
import { WebsitePhotos } from "./WebsitePhotos";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { PhotoSuggestions } from "./PhotoSuggestions";
import type { Media } from "@/lib/types";

/** A saved business, to edit instead of creating a new one. */
export type ExistingBusiness = {
  id: string; name: string; industryId: string; description: string | null; products: string | null; targetSegments: string | null;
  geographicMarkets: string | null; acquisitionGoals: string | null; city: string | null; address: string | null; website: string | null;
  registrationNo: string | null; foundedYear: number | null; socialLinks: string[]; media: Media[]; locations?: BusinessLocation[];
};
const asItem = (m: Media): UploadedItem => ({ mediaId: m.id, name: m.label ?? "file", progress: 100, status: "ready", media: m, category: m.kind === "document" ? "brochure" : undefined });

/** Hidden for now; a PDF a business already has stays attached when it is saved. */
const SHOW_BROCHURE_UPLOAD = false;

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
  const [sitePhotos, setSitePhotos] = useState<{ url: string; alt: string }[]>([]);
  const [siteNote, setSiteNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Draft>(b ? {
    name: b.name, industryId: b.industryId, description: b.description ?? undefined, products: b.products ?? undefined,
    targetSegments: b.targetSegments ?? undefined, geographicMarkets: b.geographicMarkets ?? undefined, acquisitionGoals: b.acquisitionGoals ?? undefined,
    city: b.city ?? undefined, address: b.address ?? undefined, website: b.website ?? undefined, registrationNo: b.registrationNo ?? undefined,
    foundedYear: b.foundedYear ?? undefined, industryGuess: { id: "", label: "", confidence: "low" },
  } : { name: "", industryId: "", industryGuess: { id: "", label: "", confidence: "low" } });
  const [places, setPlaces] = useState<LocationRow[]>(() =>
    b?.locations?.length ? b.locations.map(locationRow) : [locationRow({ address: b?.address ?? "", city: b?.city ?? "" })]);
  const [pinAsk, setPinAsk] = useState(0);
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
      const res = await clientApi<Draft & { websiteImages?: { url: string; alt: string }[]; note?: string; socialLinks?: string[]; locations?: BusinessLocation[] }>(
        "/v1/business/describe", { method: "POST", body: { description } });
      const { websiteImages, note, socialLinks, locations, ...d } = res;
      // Locations AI found are added to the ones already typed, then pinned on the map.
      const found = locations?.length ? locations : d.address || d.city ? [{ address: d.address, city: d.city }] : [];
      if (found.length) {
        setPlaces((cur) => {
          const kept = cur.filter((r) => !isBlank(r));
          const same = (x: BusinessLocation) => kept.some((k) => `${k.address}|${k.city}`.toLowerCase() === `${x.address}|${x.city}`.toLowerCase());
          return [...kept, ...found.filter((x) => !same(x)).map(locationRow)].slice(0, MAX_LOCATIONS);
        });
        setPinAsk((n) => n + 1);
      }
      setSitePhotos(websiteImages ?? []);
      setSiteNote(note ?? "");
      if (socialLinks?.length) setSocialLinksText((cur) => (cur.trim() ? cur : socialLinks.join("\n")));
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
      const { industryGuess: _guess, ...rest } = form;
      const locations = places.filter((r) => !isBlank(r)).map(({ label, address, city, lat, lng }) => ({ label, address, city, lat: lat ?? null, lng: lng ?? null }));
      // The first location is the main one.
      // Not shown on the form, so it has to fit the limit by itself.
      const fields = { ...rest, businessModel: rest.businessModel?.slice(0, 120), locations, address: locations[0]?.address ?? "", city: locations[0]?.city ?? "" };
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
              <label htmlFor="description">Describe the business, or paste your website link</label>
              <textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={1500} autoFocus
                placeholder="e.g. www.yourbusiness.com — or: We manufacture premium modular furniture in Pune and want orders from homeowners and interior designers." />
              <p className="small muted" style={{ margin: 0 }}>With a website link, AI reads the details and finds photos there for you to pick.</p>
            </div>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button type="button" className="btn btn-ai" disabled={drafting || !description.trim()} onClick={draft}>{drafting ? "Reading… (up to a minute)" : "Fill the form"}</button>
              <button type="button" className="btn btn-g" onClick={() => setAiOpen(false)}>Cancel</button>
            </div>
          </div>
        ) : null}

        {siteNote ? <p className="bf-ai-note">{siteNote}</p> : null}

        {form.industryGuess.id ? (
          <p className="bf-ai-note">
            ✨ AI read this as <b>{form.industryGuess.label}</b> ({form.industryGuess.confidence} confidence). Check the details below and fix anything before saving.
          </p>
        ) : null}

        <section className="bf-sec">
          <div className="bf-sec-h"><span className="bf-num">1</span><div><h3>Photos &amp; videos</h3><p>The first photo is the cover at the top of your public page.</p></div></div>
          <PhotoSuggestions name={form.name} industryId={form.industryId} industryLabel={industry?.label} sector={industry?.sector}
            products={form.products} about={form.description} ask={photoAsk} room={11 - gallery.length}
            onPick={(files) => setIncoming((x) => ({ id: (x?.id ?? 0) + 1, files }))}
            present={gallery.map((m) => m.name)} onRemove={(file) => setGallery((g) => g.filter((m) => m.name !== file))}>
            <MediaUploader items={gallery} onChange={setGallery} max={11} coverFirst accept="image/*,video/*" incoming={incoming}
              title="Add photos and videos" hint="Drag files here or click to choose. Up to 11." />
            <WebsitePhotos photos={sitePhotos} present={gallery.map((m) => m.name)} room={11 - gallery.length}
              onPick={(files) => setIncoming((x) => ({ id: (x?.id ?? 0) + 1, files }))}
              onRemove={(file) => setGallery((g) => g.filter((m) => m.name !== file))} />
          </PhotoSuggestions>
        </section>

        <section className="bf-sec">
          <div className="bf-sec-h"><span className="bf-num">2</span><div><h3>Basics</h3><p>What the business is called and what it does.</p></div></div>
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
          <div className="bf-sec-h"><span className="bf-num">3</span><div><h3>Location &amp; reach</h3><p>Where you are and where your customers are.</p></div></div>
          <div className="col" style={{ gap: 14 }}>
            <BusinessLocations rows={places} onChange={setPlaces} pinAsk={pinAsk} />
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
            {SHOW_BROCHURE_UPLOAD ? (
              <div className="field">
                <label>Brochure (PDF, optional)</label>
                <MediaUploader items={brochure} onChange={setBrochure} max={1} accept="application/pdf" category="brochure" compact
                  icon="📄" title="Add a brochure" hint="A menu, catalogue or portfolio visitors can download." />
              </div>
            ) : null}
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
