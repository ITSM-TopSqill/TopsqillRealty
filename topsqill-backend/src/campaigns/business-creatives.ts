import type { Industry, Sector } from "../business/industries";

/** The button and the one-line ask an ad ends with, by sector - a bakery says "Order now", a clinic "Book an appointment". */
const SECTOR_CTA: Record<Sector, { cta: string; ask: string; whatsapp: string }> = {
  realty: { cta: "Book a site visit", ask: "Book a site visit this weekend", whatsapp: "Would Saturday or Sunday suit you for a visit?" },
  property: { cta: "Get a quote", ask: "Get a free quote", whatsapp: "Can we call you to understand the requirement?" },
  ecommerce: { cta: "Shop now", ask: "Order now", whatsapp: "Shall I share the price and delivery time?" },
  education: { cta: "Enquire now", ask: "Reserve your seat", whatsapp: "Would you like the course brochure and next batch dates?" },
  healthcare: { cta: "Book an appointment", ask: "Book an appointment", whatsapp: "Which day suits you for an appointment?" },
  finance: { cta: "Check eligibility", ask: "Check your eligibility in minutes", whatsapp: "Can we call you to explain the options?" },
  automotive: { cta: "Book a test drive", ask: "Book a test drive", whatsapp: "When would you like the test drive?" },
  hospitality: { cta: "Order now", ask: "Order or book now", whatsapp: "What date and how many people should we plan for?" },
  technology: { cta: "Book a demo", ask: "Book a free demo", whatsapp: "When can we show you a quick demo?" },
  b2b: { cta: "Get a quote", ask: "Request a quote", whatsapp: "Can we set up a short call this week?" },
  entertainment: { cta: "Book now", ask: "Book your spot", whatsapp: "How many tickets or spots should we hold?" },
  home_services: { cta: "Book a visit", ask: "Book a visit today", whatsapp: "What time suits you for the visit?" },
  other: { cta: "Enquire now", ask: "Send an enquiry", whatsapp: "How can we help?" },
};

export function ctaFor(industry: Industry | null) {
  return SECTOR_CTA[industry?.sector ?? "other"] ?? SECTOR_CTA.other;
}

export type BusinessAdInput = {
  businessName: string; city: string; industry: Industry | null;
  listing: { name: string; description: string | null; priceInr: number | null; facts: string[] };
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Ad copy for one business listing, built from what the seller actually wrote - never invented claims. */
export function businessListingCreatives({ businessName, city, industry, listing }: BusinessAdInput) {
  const { cta, ask, whatsapp } = ctaFor(industry);
  const price = listing.priceInr ? inr(listing.priceInr) : null;
  const first = (listing.description ?? "").split(/(?<=[.!?])\s+/)[0]?.slice(0, 200) || listing.facts[0] || `From ${businessName} in ${city}.`;
  const facts = listing.facts.slice(0, 3);
  return {
    cta,
    headlines: [
      `${listing.name}${price ? ` | ${price}` : ""}`.slice(0, 40),
      `${businessName}, ${city}`.slice(0, 40),
      ask.slice(0, 40),
    ],
    primaryTexts: [
      `${listing.name}${price ? ` at ${price}` : ""}. ${first} ${ask} ✨`.replace(/\s+/g, " ").slice(0, 280),
      `Looking for ${listing.name.toLowerCase()} in ${city}? ${businessName}${facts.length ? ` - ${facts.join(" · ")}` : ""}. Tap to ${cta.toLowerCase()}.`.slice(0, 280),
    ],
    googleAd: {
      headlines: [listing.name.slice(0, 30), `${businessName}`.slice(0, 30), price ? `From ${price}`.slice(0, 30) : `In ${city}`.slice(0, 30), cta.slice(0, 30)],
      descriptions: [first.slice(0, 90), `${businessName} in ${city}. ${ask}.`.slice(0, 90)],
    },
    whatsappTemplate: `Hi {{1}}, thanks for your interest in ${listing.name}${price ? ` (${price})` : ""} from ${businessName}. ${whatsapp}`,
  };
}

/** Cuts text to a platform's limit at a word boundary, so an ad never goes out with half a word. */
export function fit(text: unknown, max: number): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : s.slice(0, max)).replace(/[\s,.;:–-]+$/, "");
}

/**
 * Meta and Google reject ads over their character limits. Whatever the AI (or the fallback) wrote is
 * held to them: 40 for a Meta headline, 280 for its text, 30 for a Google headline, 90 for a description.
 */
export function fitCreatives<T extends Record<string, unknown>>(cr: T): T {
  const out: Record<string, unknown> = { ...cr };
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  out.headlines = list(cr.headlines).map((h) => fit(h, 40)).filter(Boolean).slice(0, 3);
  out.primaryTexts = list(cr.primaryTexts).map((t) => fit(t, 280)).filter(Boolean).slice(0, 2);
  const g = (cr.googleAd ?? {}) as Record<string, unknown>;
  out.googleAd = {
    headlines: list(g.headlines).map((h) => fit(h, 30)).filter(Boolean).slice(0, 15),
    descriptions: list(g.descriptions).map((d) => fit(d, 90)).filter(Boolean).slice(0, 4),
  };
  if (typeof cr.whatsappTemplate === "string") out.whatsappTemplate = fit(cr.whatsappTemplate, 1000);
  return out as T;
}

/**
 * What a budget is likely to buy for a local business, by sector: typical Indian Meta/Google benchmarks
 * (cost per thousand views, click rate, share of clicks that enquire, share of enquiries worth a reply).
 * An estimate to plan with, shown as "Forecast"; real numbers replace it once the ads run.
 */
const BENCH: Partial<Record<Sector, { cpm: number; ctr: number; cvr: number; q: number }>> = {
  realty: { cpm: 160, ctr: 0.009, cvr: 0.06, q: 0.35 },
  hospitality: { cpm: 90, ctr: 0.015, cvr: 0.07, q: 0.55 },
  ecommerce: { cpm: 90, ctr: 0.014, cvr: 0.05, q: 0.5 },
  entertainment: { cpm: 90, ctr: 0.014, cvr: 0.06, q: 0.5 },
  healthcare: { cpm: 120, ctr: 0.011, cvr: 0.06, q: 0.55 },
  education: { cpm: 120, ctr: 0.011, cvr: 0.05, q: 0.45 },
  home_services: { cpm: 110, ctr: 0.012, cvr: 0.07, q: 0.55 },
  automotive: { cpm: 130, ctr: 0.01, cvr: 0.04, q: 0.4 },
  finance: { cpm: 150, ctr: 0.008, cvr: 0.03, q: 0.35 },
  b2b: { cpm: 160, ctr: 0.008, cvr: 0.03, q: 0.4 },
  technology: { cpm: 150, ctr: 0.009, cvr: 0.035, q: 0.4 },
};
const DEFAULT_BENCH = { cpm: 110, ctr: 0.012, cvr: 0.05, q: 0.5 };

export function businessForecast(budgetInr: number, sector: Sector | undefined) {
  const b = (sector && BENCH[sector]) || DEFAULT_BENCH;
  const impressions = (budgetInr / b.cpm) * 1000;
  const clicks = Math.round(impressions * b.ctr);
  const leads = Math.max(1, Math.round(clicks * b.cvr));
  const qualified = Math.max(1, Math.round(leads * b.q));
  return {
    reach: Math.round(impressions / 1.8),          // people see an ad about 1.8 times over a campaign
    clicks, leads, qualified,
    qualifiedRatePct: Math.round(b.q * 100),
    costPerLead: Math.round(budgetInr / leads),
    costPerQualifiedLead: Math.round(budgetInr / qualified),
  };
}
