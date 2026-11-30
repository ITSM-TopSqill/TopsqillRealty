/**
 * Competitive Creative Intelligence (Module 8): unlike the Creative
 * Analyser (Module 3, competitor ads only) or the Market Gap Engine
 * (Module 5, business profile text only), this compares the member's own
 * REAL campaign creative and REAL recorded performance (spend, leads,
 * qualified leads) against competitor creative patterns already analysed
 * elsewhere in this feature - so a recommendation can be grounded in "your
 * own campaign X converts better with quality-led copy than your campaign
 * Y did with price-led copy", not a guess about how competitors perform.
 */
export const CATEGORIES = [
  "creative_similarity", "overused_message", "missing_benefit", "weak_hook",
  "missing_format", "unclear_cta", "missing_proof", "new_opportunity",
] as const;
export type Category = (typeof CATEGORIES)[number];

export type CreativeIntelligenceFinding = {
  id: string;
  category: Category;
  observation: string;
  /** Must cite something real: one of your own campaigns (by name/metric) and/or a competitor's analysed creative - never a bare assertion. */
  evidence: string;
  recommendation: string;
  confidence: "low" | "medium" | "high";
  risk: string;
};

export function validateFindings(items: CreativeIntelligenceFinding[]) {
  const ids = new Set(CATEGORIES as readonly string[]);
  for (const f of items) {
    if (!ids.has(f.category)) throw new Error(`"${f.category}" isn't a real finding category.`);
    if (!["low", "medium", "high"].includes(f.confidence)) throw new Error(`Invalid confidence "${f.confidence}".`);
    if (!f.evidence?.trim()) throw new Error("A finding with no evidence isn't usable.");
    if (!f.recommendation?.trim()) throw new Error("A finding with no recommendation isn't usable.");
  }
}
