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
