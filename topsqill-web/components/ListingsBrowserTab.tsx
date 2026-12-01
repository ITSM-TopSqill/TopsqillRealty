"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { clientApi } from "@/lib/api";

type Business = { id: string; name: string };
type FieldDef = { key: string; label: string; type: string };
type ListingFields = { fieldGroup: string; fields: FieldDef[] };
type BusinessListing = { id: string; name: string; fieldGroup: string; fields: Record<string, unknown>; status: string; description: string | null };

const GROUP_LABEL: Record<string, string> = {
  product: "Product", project_service: "Service / project", course: "Course", appointment: "Appointment-based service", vehicle: "Vehicle", booking: "Booking",
};

function fieldValue(f: FieldDef, v: unknown) {
  if (v === undefined || v === null || v === "") return null;
  if (f.type === "number" && f.key.toLowerCase().includes("inr")) return `₹${Number(v).toLocaleString("en-IN")}`;
  return String(v);
}

/**
 * A read-only, cross-business view of every listing - pick a business from
 * the dropdown, see only its listings. Creating a listing is deliberately
 * NOT offered here: that already happens on the business's own page, where
 * the business context is fixed by construction, so a free-floating create
 * button here would risk saving against the wrong one.
 */
export function ListingsBrowserTab() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessId, setBusinessId] = useState("");
  const [schema, setSchema] = useState<ListingFields | null>(null);
  const [items, setItems] = useState<BusinessListing[]>([]);

  useEffect(() => {
    clientApi<{ items: Business[] }>("/v1/business").then((r) => { setBusinesses(r.items); if (r.items[0]) setBusinessId(r.items[0].id); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!businessId) { setSchema(null); setItems([]); return; }
    clientApi<ListingFields>(`/v1/business/${businessId}/listing-fields`).then(setSchema).catch(() => setSchema(null));
    clientApi<{ items: BusinessListing[] }>(`/v1/business/${businessId}/listings`).then((r) => setItems(r.items)).catch(() => setItems([]));
  }, [businessId]);

  if (!businesses.length) {
    return <p className="small muted">Add a business profile first, so its listings show up here.</p>;
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card pad">
        <b>Listings</b>
        <p className="small muted" style={{ marginTop: 2, maxWidth: "60ch" }}>
          Every listing here is filtered to one of your own businesses - pick one below. To add or remove a listing, do it from that business&apos;s own page, where it can&apos;t be saved against the wrong one.
          Looking to browse every business&apos;s listings, not just your own? <Link href="/listings?category=business">See all business listings →</Link>
        </p>
        <div className="field" style={{ margin: "10px 0 0", maxWidth: 320 }}>
          <label htmlFor="listings-biz">Business</label>
          <select id="listings-biz" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
            {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      </div>

      {schema ? (
        <div className="col" style={{ gap: 8 }}>
          {items.length ? items.map((l) => (
            <div key={l.id} className="card pad">
              <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
                <b className="small">{l.name}</b>
                <span className="pill small">{GROUP_LABEL[l.fieldGroup] ?? l.fieldGroup} · {l.status}</span>
              </div>
              <div className="row" style={{ gap: 14, flexWrap: "wrap", marginTop: 6 }}>
                {schema.fields.map((f) => {
                  const v = fieldValue(f, l.fields?.[f.key]);
                  return v ? <span key={f.key} className="small muted">{f.label}: <span style={{ color: "var(--text)" }}>{v}</span></span> : null;
                })}
              </div>
              {l.description ? <p className="small muted" style={{ marginTop: 6 }}>{l.description}</p> : null}
            </div>
          )) : (
            <div className="card pad">
              <p className="small muted">No listings for this business yet.</p>
              <Link href={`/business/${businessId}`} className="small">Add one from its business page →</Link>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
