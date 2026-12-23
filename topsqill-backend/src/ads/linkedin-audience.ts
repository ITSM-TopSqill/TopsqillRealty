/**
 * Who sees a LinkedIn campaign beyond its city: job functions, seniority and company size, LinkedIn's
 * professional targeting (the reason to pay LinkedIn's prices). AI picks them per campaign, the member
 * can edit them, and before launch the audience is checked with LinkedIn and widened if it's too small.
 */

/** LinkedIn's standard job functions (urn:li:function:N). */
export const JOB_FUNCTIONS: Record<number, string> = {
  1: "Accounting", 2: "Administrative", 3: "Arts and Design", 4: "Business Development", 5: "Community and Social Services",
  6: "Consulting", 7: "Education", 8: "Engineering", 9: "Entrepreneurship", 10: "Finance", 11: "Healthcare Services",
  12: "Human Resources", 13: "Information Technology", 14: "Legal", 15: "Marketing", 16: "Media and Communication",
  17: "Military and Protective Services", 18: "Operations", 19: "Product Management", 20: "Program and Project Management",
  21: "Purchasing", 22: "Quality Assurance", 23: "Real Estate", 24: "Research", 25: "Sales", 26: "Support",
};
/** LinkedIn seniorities (urn:li:seniority:N). */
export const SENIORITIES: Record<number, string> = {
  1: "Unpaid", 2: "Training", 3: "Entry", 4: "Senior", 5: "Manager", 6: "Director", 7: "VP", 8: "CXO", 9: "Partner", 10: "Owner",
};
/** Company sizes (employees), as LinkedIn's staff count ranges. */
export const STAFF_SIZES = ["1", "2-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5001-10000", "10001+"] as const;
export type StaffSize = (typeof STAFF_SIZES)[number];

export type LinkedInAudience = { jobFunctions: number[]; seniorities: number[]; staffSizes: StaffSize[]; why?: string };

/** Below this many people a LinkedIn campaign delivers poorly; the audience is widened until it's reached. */
export const AUDIENCE_TARGET = 30_000;
/** LinkedIn won't run a campaign for fewer people than this. */
export const AUDIENCE_MIN = 300;

/** Shortens text to at most `max` characters, cutting at the last whole word rather than mid-word. */
export function trimWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[,;:\s]+$/, "");
}

export function cleanAudience(a: unknown): LinkedInAudience {
  const x = (a ?? {}) as Record<string, unknown>;
  const ids = (v: unknown, ok: Record<number, string>, max: number) =>
    [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && ok[n]))].sort((p, q) => p - q).slice(0, max);
  const staffSizes = [...new Set((Array.isArray(x.staffSizes) ? x.staffSizes : []).map(String).filter((s): s is StaffSize => (STAFF_SIZES as readonly string[]).includes(s)))]
    .sort((p, q) => STAFF_SIZES.indexOf(p) - STAFF_SIZES.indexOf(q));
  const why = typeof x.why === "string" ? trimWords(x.why.trim(), 240) : undefined;
  return { jobFunctions: ids(x.jobFunctions, JOB_FUNCTIONS, 8), seniorities: ids(x.seniorities, SENIORITIES, 10), staffSizes, ...(why ? { why } : {}) };
}

export const isNarrowed = (a: LinkedInAudience | null | undefined) => !!a && (a.jobFunctions.length + a.seniorities.length + a.staffSizes.length) > 0;

const staffUrn = (s: StaffSize) => {
  if (s === "1") return "urn:li:staffCountRange:(1,1)";
  if (s === "10001+") return "urn:li:staffCountRange:(10001,2147483647)";
  const [lo, hi] = s.split("-");
  return `urn:li:staffCountRange:(${lo},${hi})`;
};

/** The facets and values, in LinkedIn's terms (locations first). */
export function facetGroups(locations: string[], a?: LinkedInAudience | null) {
  const groups: { facet: string; values: string[] }[] = [{ facet: "urn:li:adTargetingFacet:locations", values: [...new Set(locations)].slice(0, 20) }];
  if (a?.jobFunctions.length) groups.push({ facet: "urn:li:adTargetingFacet:jobFunctions", values: a.jobFunctions.map((n) => `urn:li:function:${n}`) });
  if (a?.seniorities.length) groups.push({ facet: "urn:li:adTargetingFacet:seniorities", values: a.seniorities.map((n) => `urn:li:seniority:${n}`) });
  if (a?.staffSizes.length) groups.push({ facet: "urn:li:adTargetingFacet:staffCountRanges", values: a.staffSizes.map(staffUrn) });
  return groups;
}

/** The campaign's targetingCriteria: every facet must match (AND), any value within one (OR). */
export function targetingCriteria(locations: string[], a?: LinkedInAudience | null) {
  return { include: { and: facetGroups(locations, a).map((g) => ({ or: { [g.facet]: g.values } })) } };
}

/** The same criteria in Rest.li query syntax, for LinkedIn's audienceCounts. */
export function countQuery(locations: string[], a?: LinkedInAudience | null) {
  const enc = (s: string) => encodeURIComponent(s).replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/,/g, "%2C");
  const parts = facetGroups(locations, a).map((g) => `(or:(${enc(g.facet)}:List(${g.values.map(enc).join(",")})))`);
  return `q=targetingCriteriaV2&targetingCriteria=(include:(and:List(${parts.join(",")})))`;
}

/** One step wider: drop company size first, then seniority, then job functions; null when only the city is left. */
export function widerAudience(a: LinkedInAudience): { audience: LinkedInAudience; dropped: string } | null {
  if (a.staffSizes.length) return { audience: { ...a, staffSizes: [] }, dropped: "company size" };
  if (a.seniorities.length) return { audience: { ...a, seniorities: [] }, dropped: "seniority" };
  if (a.jobFunctions.length) return { audience: { ...a, jobFunctions: [] }, dropped: "job function" };
  return null;
}

/** "Managers and Directors in Administrative, HR · companies of 51-200 staff". */
export function describeAudience(a: LinkedInAudience | null | undefined) {
  if (!isNarrowed(a)) return "Everyone on LinkedIn in the campaign's area";
  const parts: string[] = [];
  if (a!.seniorities.length) parts.push(a!.seniorities.map((n) => SENIORITIES[n]).join(", "));
  if (a!.jobFunctions.length) parts.push(`in ${a!.jobFunctions.map((n) => JOB_FUNCTIONS[n]).join(", ")}`);
  if (a!.staffSizes.length) parts.push(`at companies of ${a!.staffSizes.join(", ")} staff`);
  return parts.join(" ");
}

const PROFESSIONALS = [4, 5, 6, 7, 8, 9, 10];   // Senior and above: people with buying power

/**
 * A sensible audience without AI, from the business type and what's advertised. Kept broad on purpose:
 * one or two facets, so a single city still has enough people.
 */
export function rulesAudience(i: { industryId?: string | null; text?: string; property?: boolean }): LinkedInAudience {
  const t = `${i.industryId ?? ""} ${i.text ?? ""}`.toLowerCase();
  if (i.property || /real_estate|propert|flat|apartment|villa|plot|bhk|office space|commercial/.test(t)) {
    if (/office|commercial|shop|warehouse|co-?work|lease/.test(t)) {
      return { jobFunctions: [4, 10, 18, 23], seniorities: [6, 7, 8, 9, 10], staffSizes: [], why: "Commercial property: decision makers in business development, finance, operations and real estate." };
    }
    return { jobFunctions: [], seniorities: PROFESSIONALS, staffSizes: [], why: "Homes: working professionals at senior level and above, who are likelier to buy." };
  }
  if (/restaurant|cafe|cater|food|bakery|pastr|cake|platter/.test(t)) {
    return { jobFunctions: [2, 12, 18], seniorities: [4, 5, 6], staffSizes: ["51-200", "201-500", "501-1000", "1001-5000", "5001-10000", "10001+"], why: "Office orders: admin, HR and operations people at companies big enough to order for teams and events." };
  }
  if (/software|saas|it_|technology|digital|marketing_agency|agency/.test(t)) {
    return { jobFunctions: [4, 13, 15], seniorities: [5, 6, 7, 8, 10], staffSizes: [], why: "Business software and services: managers and leaders in IT, marketing and business development." };
  }
  if (/school|education|coaching|training|course/.test(t)) {
    return { jobFunctions: [], seniorities: [3, 4, 5], staffSizes: [], why: "Courses and training: early and mid-career professionals." };
  }
  return { jobFunctions: [], seniorities: PROFESSIONALS, staffSizes: [], why: "Working professionals at senior level and above." };
}

/** The AI's menu: the ids it may pick from. */
export function audiencePromptMenu() {
  const list = (o: Record<number, string>) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join(", ");
  return `Job functions: ${list(JOB_FUNCTIONS)}.\nSeniorities: ${list(SENIORITIES)}.\nCompany sizes (employees): ${STAFF_SIZES.join(", ")}.`;
}
