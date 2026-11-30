import type { listings } from "../db/schema";

/**
 * Grounding text for a real estate listing, parallel to industryContextText()
 * for a generic business profile. Lets Competitive Discovery / Market Gap /
 * Strategy ground themselves in a real listing's own attributes instead of
 * requiring a generic Business profile - real estate was excluded from that
 * generic taxonomy on purpose, so this is its own grounding path, not a
 * workaround.
 */
export function listingContextText(l: typeof listings.$inferSelect): string {
  const bhk = l.bhk ? `${l.bhk} BHK` : "";
  const amenities = (l.amenities ?? []).slice(0, 8).join(", ");
  return [
    `Listing: ${l.title}`,
    `Purpose: ${l.purpose === "rent" ? "for rent" : "for sale"}`,
    [bhk, l.kind].filter(Boolean).join(" ") && `Type: ${[bhk, l.kind].filter(Boolean).join(" ")}`,
    l.priceInr ? `Price: ₹${Number(l.priceInr).toLocaleString("en-IN")}${l.purpose === "rent" ? "/month" : ""}` : "",
    l.areaSqft ? `Area: ${Number(l.areaSqft).toLocaleString("en-IN")} sq ft` : "",
    `Location: ${l.locality}, ${l.city}`,
    l.possession && `Possession: ${l.possession}`,
    l.furnishing && `Furnishing: ${l.furnishing}`,
    amenities && `Amenities: ${amenities}`,
    l.description && `Description: ${l.description.slice(0, 400)}`,
  ].filter(Boolean).join("\n");
}
