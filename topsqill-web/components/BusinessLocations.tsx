"use client";

import { useEffect, useRef, useState } from "react";
import { clientApi } from "@/lib/api";
import { LocationsMap } from "./LocationsMap";

export type BusinessLocation = { label?: string; address?: string; city?: string; lat?: number | null; lng?: number | null };
export type LocationRow = BusinessLocation & { id: string; approximate?: boolean; missed?: boolean };

export const MAX_LOCATIONS = 10;
let made = 0;
export const locationRow = (l: BusinessLocation = {}): LocationRow => ({ ...l, id: `loc-${Date.now()}-${made++}` });
export const isBlank = (l: BusinessLocation) => !l.label?.trim() && !l.address?.trim() && !l.city?.trim() && l.lat == null;

type Place = { label: string; lat: number; lng: number; locality: string | null; city: string | null };
const search = (q: string) => clientApi<{ items: Place[] }>(`/v1/geo/search?q=${encodeURIComponent(q)}`).then((r) => r.items[0]).catch(() => undefined);

/** Where an address is: the full address first, then its pincode, then just its city (approximate pins). */
async function findPin(l: BusinessLocation): Promise<{ lat: number; lng: number; approximate: boolean } | null> {
  const full = [l.address, l.city].filter(Boolean).join(", ");
  const exact = full ? await search(full) : undefined;
  // With no street address, a match is only the city.
  if (exact) return { lat: exact.lat, lng: exact.lng, approximate: !l.address?.trim() };
  // The map often doesn't know a building; its pincode still puts the pin in the right neighbourhood.
  const pincode = l.address?.match(/\b[1-9]\d{2}\s?\d{3}\b/)?.[0].replace(/\s/, "");
  const wait = () => new Promise((r) => setTimeout(r, 1100));
  let area: Place | undefined;
  if (l.address && pincode) { await wait(); area = await search(pincode); }
  if (!area && l.address && l.city) { await wait(); area = await search(l.city); }
  return area ? { lat: area.lat, lng: area.lng, approximate: true } : null;
}

/** The business's places: add as many as it has (up to ten), each with its pin on the map. */
export function BusinessLocations({ rows, onChange, pinAsk = 0 }: {
  rows: LocationRow[];
  onChange: (update: (rows: LocationRow[]) => LocationRow[]) => void;
  /** Bumped when AI fills the form: pins every location that has an address and no pin yet. */
  pinAsk?: number;
}) {
  const [active, setActive] = useState(0);
  const [pinning, setPinning] = useState(false);
  const latest = useRef(rows);
  latest.current = rows;
  const patch = (id: string, p: Partial<LocationRow>) => onChange((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r)));

  async function pin(list: LocationRow[]) {
    setPinning(true);
    for (const [i, l] of list.entries()) {
      // The map service allows about one search a second.
      if (i) await new Promise((r) => setTimeout(r, 1100));
      const at = await findPin(l);
      patch(l.id, at ? { ...at, missed: false } : { missed: true });
    }
    setPinning(false);
  }
  useEffect(() => {
    if (!pinAsk) return;
    void pin(latest.current.filter((r) => r.lat == null && (r.address || r.city)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinAsk]);

  /** A pin placed by hand; an empty address is filled from where it landed. */
  async function move(index: number, lat: number, lng: number) {
    const row = rows[index];
    if (!row) return;
    patch(row.id, { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, approximate: false, missed: false });
    if (row.address?.trim() && row.city?.trim()) return;
    const at = await clientApi<Place | null>(`/v1/geo/reverse?lat=${lat}&lng=${lng}`).catch(() => null);
    if (at) onChange((all) => all.map((r) => (r.id === row.id ? { ...r, address: r.address?.trim() ? r.address : at.label, city: r.city?.trim() ? r.city : at.city ?? "" } : r)));
  }

  const shown = Math.min(active, rows.length - 1);
  return (
    <div className="col" style={{ gap: 12 }}>
      {rows.map((r, i) => (
        <div key={r.id} className={`loc-row${rows.length > 1 && i === shown ? " on" : ""}`} onFocusCapture={() => setActive(i)} onClick={() => setActive(i)}>
          {rows.length > 1 ? (
            <div className="spread" style={{ marginBottom: 8, gap: 8 }}>
              <b className="small">Location {i + 1}{i === 0 ? " · main" : ""}</b>
              <button type="button" className="linklike small" onClick={(e) => { e.stopPropagation(); onChange((all) => all.filter((x) => x.id !== r.id)); setActive(0); }}>Remove</button>
            </div>
          ) : null}
          <div className="bf-grid">
            <div className="field">
              <label htmlFor={`${r.id}-address`}>Address</label>
              <input id={`${r.id}-address`} value={r.address ?? ""} onChange={(e) => patch(r.id, { address: e.target.value })} maxLength={300} placeholder="Street, area" />
            </div>
            <div className="field">
              <label htmlFor={`${r.id}-city`}>City</label>
              <input id={`${r.id}-city`} value={r.city ?? ""} onChange={(e) => patch(r.id, { city: e.target.value })} maxLength={120} placeholder="e.g. Mumbai" />
            </div>
          </div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
            {rows.length > 1 ? (
              <input value={r.label ?? ""} onChange={(e) => patch(r.id, { label: e.target.value })} maxLength={80} placeholder="Name, e.g. Pune branch" aria-label={`Name of location ${i + 1}`} style={{ flex: "1 1 180px" }} />
            ) : null}
            <button type="button" className="btn btn-o sm" disabled={pinning || (!r.address?.trim() && !r.city?.trim())} onClick={() => pin([r])}>📍 {r.lat != null ? "Find again" : "Find on map"}</button>
            <span className="small muted">
              {r.lat == null ? (r.missed ? "Not found: click the map to place the pin." : "Not on the map yet.")
                : r.approximate ? "Pinned near here: drag it to the exact spot." : "Pinned."}
            </span>
            {r.lat != null ? <button type="button" className="linklike small" onClick={() => patch(r.id, { lat: null, lng: null, approximate: false })}>Remove pin</button> : null}
          </div>
        </div>
      ))}
      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn btn-o sm" disabled={rows.length >= MAX_LOCATIONS} onClick={() => { onChange((all) => [...all, locationRow()]); setActive(rows.length); }}>＋ Add another location</button>
        {pinning ? <span className="small muted">Placing pins…</span> : null}
      </div>
      <LocationsMap pins={rows.map((r, i) => ({ lat: r.lat, lng: r.lng, title: r.label || `Location ${i + 1}` }))} active={shown} onMove={move} />
      <p className="small muted" style={{ margin: 0 }}>{rows.length > 1 ? `Click the map or drag a pin to set location ${shown + 1}.` : "Click the map or drag the pin to set the exact spot."}</p>
    </div>
  );
}
