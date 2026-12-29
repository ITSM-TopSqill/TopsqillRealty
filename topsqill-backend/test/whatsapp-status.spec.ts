import { describe, it, expect } from "vitest";
import { sanitizeAdvanced, effectiveAdvanced, metaFields, describeAdvanced } from "../src/campaigns/advanced";

describe("Also show on WhatsApp Status", () => {
  it("sends an enquiry campaign to the ad's page, on Status with Instagram", () => {
    const adv = effectiveAdvanced(sanitizeAdvanced({ whatsappStatus: true, bidStrategy: "cost_cap", costCapInr: 200 }), "Lead generation");
    expect(adv.objective).toBe("traffic");
    const m = metaFields(adv, false);
    expect(m.campaignObjective).toBe("OUTCOME_TRAFFIC");
    expect(m.adset).toMatchObject({ destination_type: "WEBSITE", optimization_goal: "LINK_CLICKS", bid_strategy: "LOWEST_COST_WITHOUT_CAP" });
    expect(m.targeting.publisher_platforms).toEqual(["facebook", "instagram", "whatsapp"]);
    expect(m.targeting.whatsapp_positions).toEqual(["status"]);
    expect(describeAdvanced(adv).join()).toContain("WhatsApp Status");
  });

  it("adds Instagram Stories to chosen placements", () => {
    const m = metaFields({ whatsappStatus: true, placements: { facebook: ["feed"], instagram: [] } }, false);
    expect(m.targeting.publisher_platforms).toEqual(["facebook", "instagram", "whatsapp"]);
    expect(m.targeting.instagram_positions).toEqual(["story"]);
  });

  it("keeps a reach campaign as reach, and changes nothing when off", () => {
    expect(effectiveAdvanced({ whatsappStatus: true, objective: "awareness" }, null).objective).toBe("awareness");
    expect(sanitizeAdvanced({ whatsappStatus: false })).toEqual({});
    expect(metaFields({}, false).targeting.publisher_platforms).toEqual(["facebook", "instagram"]);
  });
});
