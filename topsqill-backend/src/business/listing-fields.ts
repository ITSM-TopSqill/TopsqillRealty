import { BadRequestException } from "@nestjs/common";
import { industryById, type Sector } from "./industries";

/**
 * Dynamic listing fields for a non-real-estate business (Universal
 * Multi-Industry Support): what a member is actually selling - a product,
 * a course, an appointment-based service, a vehicle, a quoted project, or a
 * booking - needs different structured fields per kind, the same way a
 * real-estate listing has price/BHK/amenities instead of free text.
 *
 * Deliberately a handful of reused groups, not one bespoke schema per
 * industry (there are ~40): each of the 12 sectors in industries.ts maps to
 * whichever group fits what that sector actually sells. This is a lookup,
 * never a model call - the same "data, not AI" discipline as industries.ts.
 */

export const FIELD_GROUPS = ["product", "project_service", "course", "appointment", "vehicle", "booking"] as const;
export type FieldGroup = (typeof FIELD_GROUPS)[number];

const SECTOR_FIELD_GROUP: Record<Sector, FieldGroup> = {
  realty: "project_service",        // only for a buyer's business requirement; real estate listings use the property form
  ecommerce: "product",
  other: "product",
  property: "project_service",      // non-brokerage uses: construction, architecture, building materials
  home_services: "project_service",
  b2b: "project_service",
  technology: "project_service",    // SaaS/IT services: plan or engagement, not a unit-priced product
  finance: "project_service",       // a loan/policy/advisory engagement, quoted rather than unit-priced
  education: "course",
  healthcare: "appointment",
  automotive: "vehicle",
  hospitality: "booking",
  entertainment: "booking",
};

export function fieldGroupForIndustry(industryId: string): FieldGroup {
  const ind = industryById(industryId) ?? industryById("other")!;
  return SECTOR_FIELD_GROUP[ind.sector] ?? "product";
}

export function fieldGroupForSector(sector: Sector): FieldGroup {
  return SECTOR_FIELD_GROUP[sector] ?? "product";
}

export type FieldType = "text" | "textarea" | "number" | "select" | "date";
export type FieldDef = {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  placeholder?: string;
};

/** What the frontend renders, and what the backend validates against - the same definitions, so they can never drift apart. */
export const FIELD_GROUP_SCHEMAS: Record<FieldGroup, FieldDef[]> = {
  product: [
    { key: "sku", label: "SKU / model (optional)", type: "text" },
    { key: "priceInr", label: "Price (INR)", type: "number", required: true },
    { key: "compareAtPriceInr", label: "Compare-at price (optional, for a discount)", type: "number" },
    { key: "stockStatus", label: "Availability", type: "select", options: ["in_stock", "low_stock", "out_of_stock", "preorder"], required: true },
    { key: "category", label: "Category", type: "text" },
    { key: "keyFeatures", label: "Key features", type: "textarea" },
    { key: "shippingNote", label: "Shipping / delivery note", type: "text" },
    { key: "warranty", label: "Warranty / returns", type: "text", placeholder: "e.g. 7-day returns, 1-year warranty" },
  ],
  project_service: [
    { key: "priceType", label: "Pricing", type: "select", options: ["fixed", "starting_from", "quote_on_request"], required: true },
    { key: "priceInr", label: "Price / starting price (INR, leave blank if quote-only)", type: "number" },
    { key: "turnaroundTime", label: "Typical turnaround", type: "text", placeholder: "e.g. 2-3 weeks" },
    { key: "serviceArea", label: "Service area / geography", type: "text" },
    { key: "credentials", label: "Certifications / credentials", type: "text" },
    { key: "whatIsIncluded", label: "What's included", type: "textarea" },
    { key: "experience", label: "Experience / past clients", type: "text" },
  ],
  course: [
    { key: "feeInr", label: "Fee (INR)", type: "number", required: true },
    { key: "duration", label: "Duration", type: "text", placeholder: "e.g. 6 weeks, 1 semester" },
    { key: "mode", label: "Mode", type: "select", options: ["online", "offline", "hybrid"], required: true },
    { key: "level", label: "Level / eligibility", type: "text" },
    { key: "startDate", label: "Next start date", type: "date" },
    { key: "certificationOffered", label: "Certification offered", type: "text" },
    { key: "location", label: "Where it's held", type: "text", placeholder: "Centre address, or Online" },
  ],
  appointment: [
    { key: "priceInr", label: "Price (INR, optional)", type: "number" },
    { key: "durationMinutes", label: "Typical duration (minutes)", type: "number" },
    { key: "practitionerOrFacility", label: "Practitioner / facility name", type: "text" },
    { key: "credentials", label: "Credentials / registration", type: "text" },
    { key: "bookingMode", label: "Booking", type: "select", options: ["walk_in", "appointment_only", "both"], required: true },
    { key: "location", label: "Location", type: "text" },
    { key: "timings", label: "Timings", type: "text", placeholder: "e.g. Mon-Sat, 10am-7pm" },
  ],
  vehicle: [
    { key: "priceInr", label: "Price (INR)", type: "number", required: true },
    { key: "year", label: "Year", type: "number" },
    { key: "condition", label: "Condition", type: "select", options: ["new", "used", "certified_pre_owned"], required: true },
    { key: "fuelType", label: "Fuel / powertrain", type: "select", options: ["petrol", "diesel", "electric", "hybrid", "cng"] },
    { key: "mileageOrRangeKm", label: "Mileage (used) or range (EV), in km", type: "number" },
    { key: "variant", label: "Variant / trim", type: "text" },
    { key: "location", label: "Where to see it", type: "text" },
  ],
  booking: [
    { key: "priceInr", label: "Price (INR)", type: "number", required: true },
    { key: "capacity", label: "Capacity (people, optional)", type: "number" },
    { key: "durationOrDates", label: "Duration / dates", type: "text" },
    { key: "cancellationTerms", label: "Cancellation terms", type: "text" },
    { key: "highlights", label: "Highlights", type: "textarea" },
    { key: "whatIsIncluded", label: "What's included", type: "textarea" },
    { key: "location", label: "Location / delivery area", type: "text" },
    { key: "availability", label: "Availability", type: "text", placeholder: "e.g. Order 24 hours ahead" },
  ],
};

/** Which select-type fields a sector's listings can be filtered by, and the one number field (if any) treated as its price for a range filter - same "lookup, not AI" rule as everything else here. */
export function filterableFieldsFor(group: FieldGroup): { selects: FieldDef[]; priceKey: string | null } {
  const schema = FIELD_GROUP_SCHEMAS[group];
  const selects = schema.filter((f) => f.type === "select");
  const priceField = schema.find((f) => f.type === "number" && f.key.toLowerCase().includes("inr"));
  return { selects, priceKey: priceField?.key ?? null };
}

/** Structural validation only (required fields present, select values real) - never an AI call. */
export function validateListingFields(group: FieldGroup, fields: Record<string, unknown>) {
  const schema = FIELD_GROUP_SCHEMAS[group];
  const clean: Record<string, unknown> = {};
  for (const f of schema) {
    const raw = fields?.[f.key];
    if (raw === undefined || raw === null || raw === "") {
      if (f.required) throw new BadRequestException(`"${f.label}" is required for this kind of listing.`);
      continue;
    }
    if (f.type === "number") {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new BadRequestException(`"${f.label}" must be a number.`);
      clean[f.key] = n;
    } else if (f.type === "select") {
      if (!f.options?.includes(String(raw))) throw new BadRequestException(`"${f.label}" must be one of: ${f.options?.join(", ")}.`);
      clean[f.key] = String(raw);
    } else {
      clean[f.key] = String(raw).slice(0, f.type === "textarea" ? 2000 : 300);
    }
  }
  return clean;
}

/** Grounding text for Competitive Intelligence - parallel to industryContextText()/listingContextText(). */
export function businessListingContextText(listing: { name: string; fieldGroup: string; fields: Record<string, unknown>; description?: string | null }): string {
  const schema = FIELD_GROUP_SCHEMAS[listing.fieldGroup as FieldGroup] ?? [];
  const lines = [`Listing: ${listing.name}`];
  for (const f of schema) {
    const v = listing.fields?.[f.key];
    if (v === undefined || v === null || v === "") continue;
    lines.push(`${f.label}: ${f.type === "number" && f.key.toLowerCase().includes("inr") ? `₹${Number(v).toLocaleString("en-IN")}` : v}`);
  }
  if (listing.description) lines.push(`Description: ${listing.description.slice(0, 400)}`);
  return lines.join("\n");
}

/** A short, single-line summary (the first couple of filled-in fields) - for the wall post and feed cards. */
export function businessListingSummaryLine(listing: { fieldGroup: string; fields: Record<string, unknown> }): string {
  const schema = FIELD_GROUP_SCHEMAS[listing.fieldGroup as FieldGroup] ?? [];
  const parts: string[] = [];
  for (const f of schema) {
    const v = listing.fields?.[f.key];
    if (v === undefined || v === null || v === "") continue;
    parts.push(f.type === "number" && f.key.toLowerCase().includes("inr") ? `₹${Number(v).toLocaleString("en-IN")}` : String(v));
    if (parts.length === 2) break;
  }
  return parts.join(" · ");
}
