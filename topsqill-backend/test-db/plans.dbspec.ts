import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, q, db, user, business } from "./helpers";
import { GenericCampaignsService } from "../src/business/generic-campaigns.service";

afterAll(() => pool.end());

describe("marketing plans (real database)", () => {
  it("a plan run as a campaign links to it; nobody else's run can claim it", async () => {
    const svc = new GenericCampaignsService(db as never, db as never);
    const owner = await user(); const other = await user(); const biz = await business(owner);
    const planId = randomUUID();
    await q("insert into generic_campaigns (id, business_id, owner_id, name, objective, conversion_event, budget_inr, days) values ($1,$2,$3,'Plan','Lead generation','Lead',8000,20)", [planId, biz, owner]);
    await svc.markRun(other, planId, "someone-elses-campaign");
    expect((await svc.get(owner, planId)).campaignId).toBeNull();
    await svc.markRun(owner, planId, "c-123");
    expect(await svc.get(owner, planId)).toMatchObject({ status: "launched", campaignId: "c-123" });
  });
});
