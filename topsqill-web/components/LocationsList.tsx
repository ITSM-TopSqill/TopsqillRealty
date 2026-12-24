import { LocationsMap } from "./LocationsMap";
import { addressLine } from "@/lib/address";
import type { BusinessLocation } from "./BusinessLocations";

/** A business's locations on its public page: the list, a map of the pins and directions. */
export function LocationsList({ locations }: { locations: BusinessLocation[] }) {
  const pinned = locations.some((l) => l.lat != null);
  if (!pinned && locations.length < 2) return null;
  return (
    <div className="card pad" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 18, marginBottom: 12 }}>{locations.length > 1 ? `Our ${locations.length} locations` : "Where to find us"}</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10, marginBottom: pinned ? 12 : 0 }}>
        {locations.map((l, i) => {
          const where = addressLine(l.address, l.city);
          return (
            <div key={i} className="small" style={{ display: "flex", gap: 8 }}>
              {l.lat != null ? <span className="loc-pin" aria-hidden>{i + 1}</span> : <span aria-hidden>📍</span>}
              <div>
                <b>{l.label || l.city || `Location ${i + 1}`}</b>
                {where ? <div className="muted">{where}</div> : null}
                {l.lat != null ? <a href={`https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}`} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 700, color: "var(--vio)" }}>Directions</a> : null}
              </div>
            </div>
          );
        })}
      </div>
      {pinned ? <LocationsMap pins={locations.map((l, i) => ({ lat: l.lat, lng: l.lng, title: l.label || `Location ${i + 1}` }))} height={260} /> : null}
    </div>
  );
}
