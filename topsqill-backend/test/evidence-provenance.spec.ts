import { describe, it, expect } from "vitest";
import { stripCompetitorPerformanceClaims, EVIDENCE_SOURCES, EVIDENCE_SOURCE_LABEL } from "../src/competitive-intelligence/evidence-provenance";

describe("stripCompetitorPerformanceClaims", () => {
  it("drops a finding that asserts a performance number tied to a named competitor", () => {
    const items = [
      { id: "1", evidence: "Rival Realty's ads have a 35% conversion rate." },
      { id: "2", evidence: "Rival Realty consistently leads with price-led copy in its ad text." },
    ];
    const kept = stripCompetitorPerformanceClaims(items, ["evidence"], ["Rival Realty"]);
    expect(kept.map((i) => i.id)).toEqual(["2"]);
  });

  it("drops a finding claiming a competitor's ad 'performs well' or is 'profitable'", () => {
    const items = [
      { id: "1", observation: "Rival Realty's campaign clearly performs well given how long it's run." },
      { id: "2", observation: "Rival Realty's ad has been running for 90 days." },
    ];
    const kept = stripCompetitorPerformanceClaims(items, ["observation"], ["Rival Realty"]);
    expect(kept.map((i) => i.id)).toEqual(["2"]);
  });

  it("keeps a finding mentioning a percentage that isn't tied to a competitor's name", () => {
    const items = [{ id: "1", evidence: "Your own campaign \"Quality launch\" has a 25% qualified rate." }];
    const kept = stripCompetitorPerformanceClaims(items, ["evidence"], ["Rival Realty"]);
    expect(kept).toHaveLength(1);
  });

  it("is a no-op when no competitor names are given", () => {
    const items = [{ id: "1", evidence: "Rival Realty has a 90% ROAS." }];
    expect(stripCompetitorPerformanceClaims(items, ["evidence"], [])).toEqual(items);
  });

  it("checks every requested text field, not just the first", () => {
    const items = [{ id: "1", observation: "No issue here.", evidence: "Rival Realty has a 40% conversion rate." }];
    const kept = stripCompetitorPerformanceClaims(items, ["observation", "evidence"], ["Rival Realty"]);
    expect(kept).toHaveLength(0);
  });
});

describe("evidence source taxonomy", () => {
  it("defines exactly the six categories the spec names, each with a human label", () => {
    expect(EVIDENCE_SOURCES).toEqual([
      "publicly_observed", "licensed_third_party", "user_provided", "first_party_observed", "platform_reported", "ai_inference",
    ]);
    for (const s of EVIDENCE_SOURCES) expect(EVIDENCE_SOURCE_LABEL[s]).toBeTruthy();
  });
});
