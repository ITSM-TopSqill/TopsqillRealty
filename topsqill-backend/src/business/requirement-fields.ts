import { BadRequestException } from "@nestjs/common";
import { type FieldDef, type FieldGroup, fieldGroupForSector } from "./listing-fields";
import type { Sector } from "./industries";

export { fieldGroupForSector };

/**
 * Dynamic requirement fields for anything other than real estate: what a
 * buyer is looking FOR, not what a seller is offering - so this is its own,
 * smaller schema per field group (a buyer describing a need has far fewer
 * relevant fields than a seller describing an offering), reusing the same
 * sector -> field group lookup a business listing in that sector would use.
 * Budget, city, timeline and notes are universal across every sector and
 * live as their own columns, not inside this per-group schema.
 */
export const REQUIREMENT_FIELD_SCHEMAS: Record<FieldGroup, FieldDef[]> = {
  product: [
    { key: "category", label: "What are you looking for", type: "text", required: true, placeholder: "e.g. Running shoes, office chairs" },
    { key: "quantity", label: "Quantity (optional)", type: "number" },
    { key: "mustHaveFeatures", label: "Must-have features", type: "textarea" },
  ],
  project_service: [
    { key: "whatYouNeed", label: "What work do you need done", type: "textarea", required: true },
    { key: "preferredCredentials", label: "Preferred certifications / credentials", type: "text" },
  ],
  course: [
    { key: "courseOrProgram", label: "Course / program", type: "text", required: true },
    { key: "preferredMode", label: "Preferred mode", type: "select", options: ["online", "offline", "hybrid"] },
  ],
  appointment: [
    { key: "serviceNeeded", label: "Service / treatment needed", type: "text", required: true },
    { key: "preferredFacilityType", label: "Preferred facility type", type: "text" },
  ],
  vehicle: [
    { key: "vehicleType", label: "Vehicle type", type: "text", required: true, placeholder: "e.g. Sedan, SUV, two-wheeler" },
    { key: "conditionPreference", label: "Condition", type: "select", options: ["new", "used", "certified_pre_owned", "any"] },
  ],
  booking: [
    { key: "eventOrBookingType", label: "What's this for", type: "text", required: true, placeholder: "e.g. Birthday party, corporate offsite" },
    { key: "preferredDates", label: "Preferred dates", type: "text" },
  ],
};

export function requirementFieldsFor(sector: Sector) {
  const group = fieldGroupForSector(sector);
  return { fieldGroup: group, fields: REQUIREMENT_FIELD_SCHEMAS[group] };
}

/** Structural validation only (required fields present, select values real) - never an AI call. */
export function validateRequirementFields(group: FieldGroup, fields: Record<string, unknown>) {
  const schema = REQUIREMENT_FIELD_SCHEMAS[group];
  const clean: Record<string, unknown> = {};
  for (const f of schema) {
    const raw = fields?.[f.key];
    if (raw === undefined || raw === null || raw === "") {
      if (f.required) throw new BadRequestException(`"${f.label}" is required for this kind of requirement.`);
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

/** A short, single-line summary of the dynamic fields - for the wall post and feed cards. */
export function requirementSummaryLine(req: { fieldGroup: string; fields: Record<string, unknown> }): string {
  // Type-specific requirements lead with what is needed, in the poster's words.
  if (typeof req.fields?.need === "string") return req.fields.need;
  const schema = REQUIREMENT_FIELD_SCHEMAS[req.fieldGroup as FieldGroup] ?? [];
  const parts: string[] = [];
  for (const f of schema) {
    const v = req.fields?.[f.key];
    if (v === undefined || v === null || v === "") continue;
    parts.push(String(v));
    if (parts.length === 2) break;
  }
  return parts.join(" · ");
}
