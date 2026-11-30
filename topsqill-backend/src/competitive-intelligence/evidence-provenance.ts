/**
 * Competitive Performance Learning (Module 11): the spec's core
 * distinction - "competitor observations are not competitor performance
 * results" - made structural rather than just a line in a prompt.
 *
 * Every piece of evidence this feature stores or generates is labelled by
 * source, using exactly the categories the spec names. And any AI output
 * that would imply a competitor's actual performance (a conversion rate,
 * ROAS, CTR, or "performs well"/"profitable" tied to a competitor's name)
 * is stripped out after generation - a competitor's ad still running, or
 * how long it has run, is never evidence it performs well, and no prompt
 * wording alone is trusted to keep that out of the output.
 */
export const EVIDENCE_SOURCES = [
  "publicly_observed", "licensed_third_party", "user_provided", "first_party_observed", "platform_reported", "ai_inference",
] as const;
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

export const EVIDENCE_SOURCE_LABEL: Record<EvidenceSource, string> = {
  publicly_observed: "Publicly observed (e.g. Meta Ad Library)",
  licensed_third_party: "Licensed third-party estimate",
  user_provided: "Entered by hand",
  first_party_observed: "Your own real campaign data",
  platform_reported: "Reported by an ad platform",
  ai_inference: "AI reasoning over the above - not a verified fact",
};

const PERFORMANCE_CLAIM_PATTERN = /\b(\d+(\.\d+)?\s*%|ROAS|CTR|CPC|CPM|conversion rate|click-?through|cost per (lead|click|acquisition)|revenue of|sales of|performs? (well|better|best)|profitable|high(ly)? converting)\b/i;

/**
 * Drops any finding/opportunity whose text fields assert a performance
 * claim in the same breath as a named competitor - the one thing nothing
 * in this feature ever actually has data for. Filters the batch rather
 * than refusing it outright, since one bad fragment shouldn't cost every
 * other genuinely evidence-backed item; an empty result after filtering
 * is handled the same way as "Claude returned nothing usable" already is.
 */
export function stripCompetitorPerformanceClaims<T extends Record<string, unknown>>(
  items: T[], textFields: (keyof T)[], competitorNames: string[],
): T[] {
  if (!competitorNames.length) return items;
  const names = competitorNames.map((n) => n.trim()).filter(Boolean);
  if (!names.length) return items;
  return items.filter((item) => {
    for (const field of textFields) {
      const text = String(item[field] ?? "");
      if (!PERFORMANCE_CLAIM_PATTERN.test(text)) continue;
      for (const name of names) {
        if (text.toLowerCase().includes(name.toLowerCase())) return false;
      }
    }
    return true;
  });
}
