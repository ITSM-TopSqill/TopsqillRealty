/**
 * Who hears about a requirement: businesses of the needed type, nearest first.
 * Within 10 km; if none, 25 km; if none, the same city. Online or all-India
 * kinds of business ignore distance.
 */
export const NOTIFY_MAX = 10;
export const PRIVATE_SECTORS = ["healthcare", "finance"];
export const ANYWHERE_INDUSTRIES = [
  "saas", "mobile_apps", "it_digital_services", "ecommerce_general", "healthtech", "subscriptions_marketplaces", "gaming",
];

export type Candidate = {
  ownerId: string; city: string | null; text: string;
  locations: { city?: string; lat?: number | null; lng?: number | null }[];
};
export type Need = { industryId: string | null; city: string | null; lat: number | null; lng: number | null; speciality: string | null };
export type Reach = "within 10 km" | "within 25 km" | "in the city" | "anywhere in India";

const ALIASES: Record<string, string> = { bangalore: "bengaluru", gurgaon: "gurugram", bombay: "mumbai", calcutta: "kolkata", madras: "chennai" };
export const cityKey = (c?: string | null) => {
  const k = (c ?? "").trim().toLowerCase();
  return ALIASES[k] ?? k;
};

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** One owner once; those who mention the speciality first, then the nearest. */
export function pickBusinesses(need: Need, candidates: Candidate[]): { ownerIds: string[]; reach: Reach | null } {
  const word = need.speciality?.trim().toLowerCase();
  const scored = candidates.map((c) => {
    let km = Infinity;
    if (need.lat != null && need.lng != null) {
      for (const l of c.locations) if (l.lat != null && l.lng != null) km = Math.min(km, distanceKm(need.lat, need.lng, l.lat, l.lng));
    }
    const sameCity = !!need.city && [c.city, ...c.locations.map((l) => l.city)].some((x) => cityKey(x) === cityKey(need.city));
    return { ownerId: c.ownerId, km, sameCity, special: !!word && c.text.toLowerCase().includes(word) };
  });
  const anywhere = (need.industryId && ANYWHERE_INDUSTRIES.includes(need.industryId)) || (!need.city && need.lat == null);
  const tiers: [Reach, (s: (typeof scored)[number]) => boolean][] = anywhere
    ? [["anywhere in India", () => true]]
    : [["within 10 km", (s) => s.km <= 10], ["within 25 km", (s) => s.km <= 25], ["in the city", (s) => s.sameCity]];
  for (const [reach, fits] of tiers) {
    const hits = scored.filter(fits).sort((a, b) => Number(b.special) - Number(a.special) || a.km - b.km);
    if (hits.length) return { ownerIds: [...new Set(hits.map((h) => h.ownerId))].slice(0, NOTIFY_MAX), reach };
  }
  return { ownerIds: [], reach: null };
}
