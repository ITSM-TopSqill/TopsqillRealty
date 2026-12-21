/**
 * A business's brochure and landing page: written by AI from the business's
 * own profile and live listings, then edited by its owner. Shown on the
 * public business page (and its own landing page, which prints as a PDF)
 * only once the owner publishes it. Photos are never stored here: the page
 * uses the business's own gallery and its listings' cover photos.
 */
export const BROCHURE_THEMES = ["brand", "midnight", "light"] as const;
export type BrochureTheme = (typeof BROCHURE_THEMES)[number];

export type Brochure = {
  headline: string;
  tagline: string;
  about: string;
  /** Where the business is heading: one or two sentences. */
  vision: string;
  /** How it works with customers, as 3-5 steps. */
  approach: { title: string; text: string }[];
  /** What it can do, as short labels. */
  capabilities: string[];
  highlights: string[];
  offerings: { title: string; text: string; listingId?: string }[];
  whyUs: { title: string; text: string }[];
  cta: { title: string; text: string };
  theme: BrochureTheme;
  published: boolean;
  source: "claude" | "rules";
  generatedAt: string;
  updatedAt: string;
};

export type BrochureBusiness = {
  name: string; industryLabel: string; description: string | null; products: string | null;
  targetSegments: string | null; geographicMarkets: string | null; city: string | null;
  foundedYear: number | null; pricingNotes?: string | null;
};
export type BrochureListing = { id: string; name: string; description: string | null; summary?: string };

const LIMITS = { headline: 90, tagline: 160, about: 900, vision: 400, item: 80, text: 260, list: 6, caps: 10, cap: 60 } as const;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Cleans any brochure-shaped input (from AI or the owner's edits) into a safe Brochure; unknown listing ids are dropped. */
export function cleanBrochure(input: Partial<Record<keyof Brochure, unknown>>, listingIds: string[], base?: Brochure | null): Omit<Brochure, "source" | "generatedAt" | "updatedAt" | "published"> {
  const ids = new Set(listingIds);
  const pairs = (v: unknown, withListing: boolean) => (Array.isArray(v) ? v : [])
    .map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const item: { title: string; text: string; listingId?: string } = { title: str(o.title, LIMITS.item), text: str(o.text, LIMITS.text) };
      if (withListing && typeof o.listingId === "string" && ids.has(o.listingId)) item.listingId = o.listingId;
      return item;
    })
    .filter((x) => x.title)
    .slice(0, LIMITS.list);
  const pick = <K extends keyof Brochure>(k: K) => (input[k] !== undefined ? input[k] : base?.[k]);
  const cta = (pick("cta") ?? {}) as Record<string, unknown>;
  const theme = pick("theme");
  return {
    headline: str(pick("headline"), LIMITS.headline),
    tagline: str(pick("tagline"), LIMITS.tagline),
    about: typeof pick("about") === "string" ? (pick("about") as string).trim().slice(0, LIMITS.about) : "",
    vision: str(pick("vision"), LIMITS.vision),
    approach: pairs(pick("approach"), false).slice(0, 5),
    capabilities: (Array.isArray(pick("capabilities")) ? (pick("capabilities") as unknown[]) : []).map((c) => str(c, LIMITS.cap)).filter(Boolean).slice(0, LIMITS.caps),
    highlights: (Array.isArray(pick("highlights")) ? (pick("highlights") as unknown[]) : []).map((h) => str(h, LIMITS.item)).filter(Boolean).slice(0, LIMITS.list),
    offerings: pairs(pick("offerings"), true),
    whyUs: pairs(pick("whyUs"), false),
    cta: { title: str(cta.title, LIMITS.item) || "Get in touch", text: str(cta.text, LIMITS.text) },
    theme: (BROCHURE_THEMES as readonly string[]).includes(theme as string) ? (theme as BrochureTheme) : "brand",
  };
}

/** A plain brochure from the profile alone, used when AI is off or fails. Never invents facts. */
export function ruleBrochure(b: BrochureBusiness, listings: BrochureListing[]) {
  const where = b.city ? ` in ${b.city}` : "";
  const products = (b.products ?? "").split(/[,\n]/).map((p) => p.trim()).filter(Boolean);
  return {
    headline: b.name,
    tagline: `${b.industryLabel}${where}`,
    about: b.description?.trim() || `${b.name} is a ${b.industryLabel.toLowerCase()} business${where}.`,
    vision: "",
    approach: [],
    capabilities: products.slice(0, 10),
    highlights: [
      b.foundedYear ? `Serving since ${b.foundedYear}` : "",
      b.geographicMarkets ? `Serving ${b.geographicMarkets}` : "",
      b.targetSegments ? `For ${b.targetSegments}` : "",
    ].filter(Boolean),
    offerings: listings.length
      ? listings.slice(0, 6).map((l) => ({ title: l.name, text: (l.description || l.summary || "").slice(0, 200), listingId: l.id }))
      : products.slice(0, 6).map((p) => ({ title: p, text: "" })),
    whyUs: [],
    cta: { title: `Talk to ${b.name}`, text: "Send an enquiry and we'll get back to you." },
  };
}

/** The AI instruction: facts only from what's given, short and warm. */
export function brochurePrompt(b: BrochureBusiness, listings: BrochureListing[]) {
  const facts = [
    `Name: ${b.name}`, `Industry: ${b.industryLabel}`,
    b.city && `Based in: ${b.city}`, b.foundedYear && `Founded: ${b.foundedYear}`,
    b.description && `About: ${b.description}`, b.products && `Offers: ${b.products}`,
    b.targetSegments && `Customers: ${b.targetSegments}`, b.geographicMarkets && `Serves: ${b.geographicMarkets}`,
    b.pricingNotes && `Pricing: ${b.pricingNotes}`,
  ].filter(Boolean).join("\n").slice(0, 3000);
  const list = listings.slice(0, 12).map((l) => `- id ${l.id}: ${l.name}${l.description || l.summary ? ` - ${(l.description || l.summary || "").slice(0, 220)}` : ""}`).join("\n");
  return `Write the copy for a one-page brochure and landing page for this business.\n\n${facts}\n\n` +
    (list ? `Its live listings:\n${list}\n\n` : "") +
    `Reply with JSON only: {"headline": "max 8 words, specific and confident", "tagline": "one sentence, max 20 words", ` +
    `"about": "2 short paragraphs, plain and warm, max 120 words", "highlights": ["3-5 short facts, max 6 words each"], ` +
    `"vision": "1-2 sentences on what the business aims to achieve for its customers, max 40 words", ` +
    `"capabilities": ["4-8 short labels of what it can do, max 5 words each"], ` +
    `"approach": [{"title": "max 3 words", "text": "one sentence"}], ` +
    `"offerings": [{"title": "", "text": "one sentence", "listingId": "id from the listings, or omit"}], ` +
    `"whyUs": [{"title": "max 4 words", "text": "one sentence"}], "cta": {"title": "max 6 words", "text": "one sentence"}}.\n` +
    `Rules: use only facts given above; never invent awards, numbers, years, prices, clients or certifications. ` +
    `Offerings: one per listing (with its listingId) when there are listings, otherwise from what it offers; at most 6. ` +
    `approach: 3-4 steps of how a customer works with them (e.g. understand, plan, deliver, support), general and honest. ` +
    `capabilities: only what the facts support; prefer the business's own words. vision: aspirational but plain, no promises of results. ` +
    `whyUs: exactly 3, based on the facts. Indian English, no emoji, no hashtags.`;
}
