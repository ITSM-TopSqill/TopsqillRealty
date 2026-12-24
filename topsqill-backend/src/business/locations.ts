export type BusinessLocation = { label?: string; address?: string; city?: string; lat?: number | null; lng?: number | null };

export const MAX_LOCATIONS = 10;

/** Trims the fields, drops empty and repeated places, and keeps a pin only when both numbers are real. */
export function cleanLocations(input: unknown): BusinessLocation[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: BusinessLocation[] = [];
  for (const raw of input as Record<string, unknown>[]) {
    const str = (k: string, max: number) => (typeof raw?.[k] === "string" ? (raw[k] as string).trim().slice(0, max) : "");
    const label = str("label", 80), address = str("address", 300), city = str("city", 120);
    const lat = Number(raw?.lat ?? NaN), lng = Number(raw?.lng ?? NaN);
    const pinned = raw?.lat != null && raw?.lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    if (!address && !city && !pinned) continue;
    const key = `${address}|${city}|${pinned ? `${lat.toFixed(4)},${lng.toFixed(4)}` : ""}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, address, city, lat: pinned ? lat : null, lng: pinned ? lng : null });
    if (out.length === MAX_LOCATIONS) break;
  }
  return out;
}
