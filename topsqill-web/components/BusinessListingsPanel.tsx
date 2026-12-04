"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { MediaSources } from "./MediaSources";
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
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [media, setMedia] = useState<UploadedItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set while editing an existing listing (to add photos, a description or details it was saved without). */
  const [editingId, setEditingId] = useState<string | null>(null);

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
    try { await clientApi(`/v1/business/listings/${id}`, { method: "PATCH", body: { status } }); refresh(); } catch { /* ignore */ }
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
            What this business actually sells, as a {GROUP_LABEL[schema.fieldGroup] ?? schema.fieldGroup}-shaped listing - this grounds Market Gap &amp; Strategy in one
            specific offering instead of just the whole business profile.
          </p>
        </div>
        <button type="button" className="btn btn-o sm" onClick={() => (adding ? resetForm() : setAdding(true))}>{adding ? "Cancel" : "+ Add listing"}</button>
      </div>

      {adding ? (
        <div className="col" style={{ gap: 8, marginTop: 10, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="bl-name">Name</label>
            <input id="bl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Air Max Trainer, Spoken English Bootcamp" />
          </div>
          {schema.fields.map((f) => (
            <div className="field" key={f.key} style={{ margin: 0 }}>
              <label htmlFor={`bl-${f.key}`}>{f.label}{f.required ? " *" : ""}</label>
              {f.type === "select" ? (
                <select id={`bl-${f.key}`} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
                  <option value="">Pick one…</option>
                  {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.type === "textarea" ? (
                <textarea id={`bl-${f.key}`} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} rows={2} />
              ) : (
                <input
                  id={`bl-${f.key}`} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                  value={values[f.key] ?? ""} placeholder={f.placeholder}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              )}
            </div>
          ))}
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="bl-desc">Description</label>
            <textarea id="bl-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={2000}
              placeholder="What it is, what makes it good, sizes or options, how ordering and delivery work. Listings with a real description get far more enquiries." />
          </div>
          <div>
            <label className="small" style={{ display: "block", marginBottom: 4, fontWeight: 700 }}>Photos and video *</label>
            {/* Already posted these on Instagram or Facebook, or have them on your phone? Pick them instead of re-uploading. */}
            <MediaSources room={10 - media.length} have={media.map((m) => m.mediaId)}
              onAdd={(added) => setMedia((prev) => [...prev, ...added.filter((a) => !prev.some((x) => x.mediaId === a.mediaId))].slice(0, 10))} />
            <MediaUploader items={media} onChange={setMedia} max={10} coverFirst accept="image/*,video/*" title="Add photos (at least one) and a video"
              hint="Several clear photos from different angles work best. The first photo is the cover, shown in search and on the wall." compact />
          </div>
          <button type="button" className="btn btn-ai sm" disabled={busy} onClick={create} style={{ alignSelf: "flex-start" }}>{busy ? "Saving…" : editingId ? "Save changes" : "Save listing"}</button>
          {error ? <p className="error small">{error}</p> : null}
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
