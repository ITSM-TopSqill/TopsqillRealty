"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { MediaSources } from "./MediaSources";
import { PhotoSuggestions } from "./PhotoSuggestions";
import { BusinessListingImport } from "./BusinessListingImport";
import { imageUrl } from "@/lib/format";
import type { Media } from "@/lib/types";

type FieldDef = { key: string; label: string; type: "text" | "textarea" | "number" | "select" | "date"; required?: boolean; options?: string[]; placeholder?: string };
type ListingFields = { fieldGroup: string; fields: FieldDef[] };
type BusinessListing = { id: string; name: string; fieldGroup: string; fields: Record<string, unknown>; description: string | null; status: string; createdAt: string; cover?: Media | null };

const GROUP_LABEL: Record<string, string> = {
  product: "Product", project_service: "Service / project", course: "Course", appointment: "Appointment-based service", vehicle: "Vehicle", booking: "Booking",
};

/**
 * Universal Multi-Industry Support, dynamic listing: a structured listing
 * for whatever this business actually sells - the field shape (product,
 * course, service, vehicle, booking) is fixed by the business's own
 * industry, the same way a real-estate listing has price/BHK/amenities
 * instead of free text. Lets Market Gap/Strategy ground themselves in one
 * specific offering instead of only the whole business profile.
 */
export function BusinessListingsPanel({ businessId }: { businessId: string }) {
  const [schema, setSchema] = useState<ListingFields | null>(null);
  const [items, setItems] = useState<BusinessListing[]>([]);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [media, setMedia] = useState<UploadedItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set while editing an existing listing (to add photos, a description or details it was saved without). */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<{ id: number; files: File[] } | undefined>();
  /** The business's name and industry, so photo suggestions fit it. */
  const [biz, setBiz] = useState<{ name: string; industryId: string; label?: string; sector?: string } | null>(null);

  function resetForm() {
    setName(""); setDescription(""); setValues({}); setMedia([]); setAdding(false); setEditingId(null); setError("");
  }

  async function startEdit(id: string) {
    setError("");
    try {
      const l = await clientApi<{ name: string; description: string | null; fields: Record<string, unknown>; media: Media[] }>(`/v1/business/public-listings/${id}`);
      setName(l.name); setDescription(l.description ?? "");
      setValues(Object.fromEntries(Object.entries(l.fields ?? {}).map(([k, v]) => [k, v == null ? "" : String(v)])));
      setMedia(l.media.map((m) => ({ mediaId: m.id, name: m.label ?? "photo", progress: 100, status: "ready", media: m })));
      setEditingId(id); setAdding(true);
    } catch (e) { setError((e as Error).message); }
  }

  function refresh() {
    clientApi<{ items: BusinessListing[] }>(`/v1/business/${businessId}/listings`).then((r) => setItems(r.items)).catch(() => {});
  }

  useEffect(() => {
    if (!businessId) return;
    clientApi<ListingFields>(`/v1/business/${businessId}/listing-fields`).then(setSchema).catch(() => {});
    Promise.all([
      clientApi<{ name: string; industryId: string }>(`/v1/business/${businessId}`),
      clientApi<{ sector: string; industries: { id: string; label: string; sector: string }[] }[]>("/v1/business/industries").catch(() => []),
    ]).then(([b, groups]) => {
      const ind = groups.flatMap((g) => g.industries).find((i) => i.id === b.industryId);
      setBiz({ name: b.name, industryId: b.industryId, label: ind?.label, sector: ind?.sector });
    }).catch(() => {});
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  async function create() {
    if (!name.trim()) { setError("Give it a name."); return; }
    if (!media.some((m) => m.status === "ready" && (m.media?.kind === "image" || /\.(jpe?g|png|webp|heic|avif|gif)$/i.test(m.name)))) {
      setError(media.some((m) => m.status !== "ready") ? "Wait for your photos to finish uploading." : "Add at least one photo - buyers skip listings without one.");
      return;
    }
    setBusy(true); setError("");
    try {
      const mediaIds = media.filter((m) => m.status === "ready").map((m) => m.mediaId);
      if (editingId) {
        await clientApi(`/v1/business/listings/${editingId}`, { method: "PATCH", body: { name, description, fields: values, mediaIds } });
      } else {
        await clientApi("/v1/business/listings", { method: "POST", body: { businessId, name, description: description || undefined, fields: values, mediaIds } });
      }
      resetForm();
      refresh();
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function setStatus(id: string, status: "active" | "paused") {
    try { await clientApi(`/v1/business/listings/${id}`, { method: "PATCH", body: { status } }); refresh(); }
    catch (e) { window.alert((e as Error).message || "Could not change this listing."); }
  }

  async function remove(id: string) {
    try { await clientApi(`/v1/business/listings/${id}`, { method: "DELETE" }); refresh(); } catch { /* ignore */ }
  }

  if (!schema) return null;

  return (
    <div className="card pad" style={{ marginTop: 16 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <b>Listings</b>
          <p className="small muted" style={{ marginTop: 2, maxWidth: "60ch" }}>
            What this business actually sells, as a {GROUP_LABEL[schema.fieldGroup] ?? schema.fieldGroup}-shaped listing - this grounds Market Intelligence in one
            specific offering instead of just the whole business profile.
          </p>
        </div>
        <span className="row" style={{ gap: 6 }}>
          <button type="button" className="btn btn-o sm" onClick={() => { setImporting((x) => !x); setAdding(false); }}>{importing ? "Close import" : "⬆ Import listings"}</button>
          <button type="button" className="btn btn-o sm" onClick={() => { if (adding) resetForm(); else { setImporting(false); setAdding(true); } }}>{adding ? "Cancel" : "+ Add listing"}</button>
        </span>
      </div>

      {importing ? <BusinessListingImport businessId={businessId} onSaved={refresh} /> : null}

      {adding ? (
        <div className="card bf" style={{ marginTop: 14, boxShadow: "none" }}>
          <div className="bf-head">
            <div>
              <h2>{editingId ? "Edit listing" : "Add a listing"}</h2>
              <p>{GROUP_LABEL[schema.fieldGroup] ?? "Listing"} details, a description and photos. Listings with clear photos and a real description get far more enquiries.</p>
            </div>
          </div>
          <div className="bf-body">

            <section className="bf-sec">
              <div className="bf-sec-h"><span className="bf-num">1</span><div><h3>Photos &amp; video *</h3><p>At least one photo. The first is the cover, shown in search and on the wall.</p></div></div>
              <MediaSources room={10 - media.length} have={media.map((m) => m.mediaId)}
                onAdd={(added) => setMedia((prev) => [...prev, ...added.filter((a) => !prev.some((x) => x.mediaId === a.mediaId))].slice(0, 10))} />
              <PhotoSuggestions name={name.trim() || biz?.name || ""} line={biz?.name} industryId={biz?.industryId ?? ""} industryLabel={biz?.label} sector={biz?.sector}
                products={name.trim() || undefined} about={description || undefined} room={10 - media.length} max={10}
                onPick={(files) => setIncoming((x) => ({ id: (x?.id ?? 0) + 1, files }))}
                present={media.map((m) => m.name)} onRemove={(file) => setMedia((g) => g.filter((m) => m.name !== file))}>
                <MediaUploader items={media} onChange={setMedia} max={10} coverFirst accept="image/*,video/*" incoming={incoming}
                  title="Add photos and a video" hint="Drag files here or click to choose. Several angles work best. Up to 10." />
              </PhotoSuggestions>
            </section>
            <section className="bf-sec">
              <div className="bf-sec-h"><span className="bf-num">2</span><div><h3>Details</h3><p>What it is and how it&apos;s priced.</p></div></div>
              <div className="bf-grid">
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="bl-name">Name *</label>
                  <input id="bl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Air Max Trainer, Spoken English Bootcamp" />
                </div>
                {schema.fields.map((f) => (
                  <div className="field" key={f.key} style={f.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                    <label htmlFor={`bl-${f.key}`}>{f.label}{f.required ? " *" : ""}</label>
                    {f.type === "select" ? (
                      <select id={`bl-${f.key}`} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
                        <option value="">Pick one…</option>
                        {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : f.type === "textarea" ? (
                      <textarea id={`bl-${f.key}`} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} rows={2} placeholder={f.placeholder} />
                    ) : (
                      <input
                        id={`bl-${f.key}`} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                        value={values[f.key] ?? ""} placeholder={f.placeholder}
                        onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                      />
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="bf-sec">
              <div className="bf-sec-h"><span className="bf-num">3</span><div><h3>Description</h3><p>Shown on the listing&apos;s own page.</p></div></div>
              <div className="field">
                <textarea id="bl-desc" aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={2000}
                  placeholder="What it is, what makes it good, sizes or options, how ordering and delivery work." />
              </div>
            </section>
          </div>
          <div className="bf-bar">
            <span className="small" style={{ color: error ? "var(--red)" : "var(--ink3)" }}>
              {error || (media.some((m) => m.status === "uploading" || m.status === "processing") ? "Waiting for uploads to finish…" : "")}
            </span>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-g" onClick={resetForm}>Cancel</button>
              <button type="button" className="btn btn-ai" disabled={busy} onClick={create}>{busy ? "Saving…" : editingId ? "Save changes" : "Save listing"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {items.length ? (
        <div className="col" style={{ gap: 6, marginTop: 10 }}>
          {items.map((l) => (
            <div key={l.id} className="spread" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 8, alignItems: "center" }}>
              <div className="row" style={{ gap: 8, alignItems: "center" }}>
                {imageUrl(l.cover, "thumb") ? (
                  <img src={imageUrl(l.cover, "thumb")!} alt="" style={{ width: 36, height: 36, borderRadius: 8, objectFit: "cover" }} />
                ) : null}
                <div>
                  <a href={`/business-listings/${l.id}`} className="small" style={{ fontWeight: 800 }}>{l.name}</a>
                  <span className="small muted" style={{ marginLeft: 8 }}>{l.status}</span>
                </div>
              </div>
              <span className="row" style={{ gap: 6 }}>
                <button type="button" className="btn btn-o sm" onClick={() => startEdit(l.id)}>Edit</button>
                {l.status === "active"
                  ? <button type="button" className="btn btn-o sm" onClick={() => setStatus(l.id, "paused")}>Unpublish</button>
                  : <button type="button" className="btn btn-o sm" onClick={() => setStatus(l.id, "active")}>Publish</button>}
                {l.status === "active" ? <a href={`/campaigns/new?business=${businessId}&item=${l.id}`} className="btn btn-o sm">📣 Promote</a> : null}
                <button type="button" className="btn btn-g sm" onClick={() => { if (window.confirm(`Delete "${l.name}"? This can't be undone.`)) remove(l.id); }}>Delete</button>
              </span>
            </div>
          ))}
        </div>
      ) : <p className="small muted" style={{ marginTop: 10 }}>No listings yet.</p>}
    </div>
  );
}
