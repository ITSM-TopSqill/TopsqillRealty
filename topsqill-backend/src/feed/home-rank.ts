/** How the home page's right column orders jobs, buyers and people. Plain functions, so they can be tested. */

const CITY_ALIASES: Record<string, string> = {
  gurugram: "gurgaon", bangalore: "bengaluru", bombay: "mumbai", madras: "chennai",
  calcutta: "kolkata", "new delhi": "delhi", poona: "pune",
};
export function cityKey(city?: string | null): string {
  const c = (city ?? "").trim().toLowerCase();
  return CITY_ALIASES[c] ?? c;
}

// Words that say nothing about what somebody does.
const FILLER = new Set(["and", "the", "for", "with", "from", "your", "our", "you", "are", "years", "year", "trusted", "best", "leading", "driven", "result", "in", "of", "at", "to"]);
export function words(...texts: (string | string[] | null | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts.flat()) for (const w of (t ?? "").toLowerCase().split(/[^a-z0-9]+/)) if (w.length > 2 && !FILLER.has(w)) out.add(w);
  return out;
}
const shared = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length;

type Me = { city?: string | null; headline?: string | null; specialties?: string[]; interests?: string[] };
export type Reason = "match" | "city" | "other";

/** Jobs: ones that match my profile first, then ones in my city, then the newest. */
export function rankJobs<J extends { title: string; category: string; skills: string[]; city: string; createdAt: Date }>(me: Me, jobs: J[]) {
  const mine = words(me.headline, me.specialties, me.interests);
  const home = cityKey(me.city);
  return jobs.map((job) => {
    const match = shared(mine, words(job.title, job.category, job.skills));
    const local = !!home && cityKey(job.city) === home;
    return { job, match, local, reason: (match ? "match" : local ? "city" : "other") as Reason };
  }).sort((a, b) => b.match - a.match || Number(b.local) - Number(a.local) || b.job.createdAt.getTime() - a.job.createdAt.getTime());
}

/** Buyers: those after what I sell first, then my city (or no city, meaning anywhere), then the newest. */
export function rankBuyers<B extends { sector: string; city?: string | null; createdAt: Date }>(myCity: string | null | undefined, mySectors: Set<string>, buyers: B[]) {
  const home = cityKey(myCity);
  const near = (c?: string | null) => (!c ? 1 : home && cityKey(c) === home ? 2 : 0);
  return buyers.map((buyer) => ({ buyer, sells: mySectors.has(buyer.sector), near: near(buyer.city) }))
    .sort((a, b) => Number(b.sells) - Number(a.sells) || b.near - a.near || b.buyer.createdAt.getTime() - a.buyer.createdAt.getTime());
}

/** People to connect with: mutual connections first, then shared line of work, my city, verified and well connected. */
export function rankPeople<P extends { city?: string | null; specialties: string[] | null; interests: string[] | null; kycVerified: boolean; mutual?: number; connectionCount?: number }>(me: Me, people: P[]) {
  const home = cityKey(me.city);
  const mine = words(me.specialties, me.interests);
  return people.map((person) => {
    const local = !!home && cityKey(person.city) === home;
    const theirs = words(person.specialties, person.interests);
    const common = [...mine].filter((w) => theirs.has(w));
    return { person, local, common };
  }).sort((a, b) => (b.person.mutual ?? 0) - (a.person.mutual ?? 0) || b.common.length - a.common.length || Number(b.local) - Number(a.local)
    || Number(b.person.kycVerified) - Number(a.person.kycVerified) || (b.person.connectionCount ?? 0) - (a.person.connectionCount ?? 0));
}
