import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { queryOn, type Q } from "./db";
import { loadAds } from "./settings";
import { adsSecret } from "./secrets";
import { crmEventBody, metaSendCrmEvent } from "./meta";

/**
 * Meta "Conversion Leads": when a lead that came from one of our Facebook/Instagram lead forms moves
 * through the CRM, the stage is sent back to Topsqill's CRM dataset, so Meta learns which people
 * turn into real buyers and can find more like them. Only leads with a Meta lead id qualify, only
 * within Meta's 28-day window, once per stage. Events are queued in `conversion_events` and sent by
 * the worker (every 15 minutes, well inside Meta's "at least once a day").
 */
export const STAGE_EVENT: Record<string, string> = {
  new: "Lead", contacted: "Contacted", site_visit: "Site Visit", negotiation: "Negotiation", booked: "Converted",
};
const WINDOW_MS = 28 * 86_400_000;   // Meta counts a stage only within 28 days of the lead
const MAX_AGE_MS = 7 * 86_400_000;   // and accepts events at most 7 days after they happened
const MAX_ATTEMPTS = 5;

type LeadLike = { id: string; ownerId: string; source: string; externalId?: string | null; campaignId?: string | null; createdAt: Date | string };

/** The event row to queue for a lead reaching a stage, or null when Meta can't use it. */
export function conversionFor(lead: LeadLike, stage: string, now = Date.now()) {
  const eventName = STAGE_EVENT[stage];
  if (!eventName || lead.source !== "meta" || !/^\d{10,20}$/.test(String(lead.externalId ?? ""))) return null;
  if (now - new Date(lead.createdAt).getTime() > WINDOW_MS) return null;
  return { id: randomUUID(), leadId: lead.id, ownerId: lead.ownerId, campaignId: lead.campaignId ?? null, stage, eventName, metaLeadId: String(lead.externalId) };
}

/** Queues the event (a stage already sent for this lead is never sent again). */
export async function queueConversion(q: Q, lead: LeadLike, stage: string) {
  const e = conversionFor(lead, stage);
  if (!e) return false;
  // The CRM dataset is Topsqill's own: leads from a business's own ad account don't belong in it.
  if (e.campaignId) {
    const [own] = await q("select 1 from campaign_deliveries where campaign_id = $1 and platform = 'meta' and meta_ad_account_id is not null limit 1", [e.campaignId]);
    if (own) return false;
  }
  const rows = await q(`insert into conversion_events (id, lead_id, owner_id, campaign_id, stage, event_name, meta_lead_id)
                        values ($1,$2,$3,$4,$5,$6,$7) on conflict (lead_id, stage) do nothing returning id`,
    [e.id, e.leadId, e.ownerId, e.campaignId, e.stage, e.eventName, e.metaLeadId]);
  return rows.length > 0;
}

/** Sends queued events. Does nothing until an admin sets the CRM dataset; events older than 7 days are dropped. */
export async function flushConversions(pool: Pool, limit = 200) {
  const q = queryOn(pool);
  const s = await loadAds(q);
  if (!s.meta.crmDatasetId) return { sent: 0, failed: 0, skipped: 0, off: true };
  const token = (await adsSecret("meta-capi-token")) || (await adsSecret("meta-ads-token"));
  if (!token) return { sent: 0, failed: 0, skipped: 0, off: true };
  const ctx = { token, version: s.meta.apiVersion };

  const skipped = await q(`update conversion_events set status = 'skipped', error = 'More than 7 days old: Meta no longer accepts it'
                            where status = 'pending' and event_time < $1 returning id`, [new Date(Date.now() - MAX_AGE_MS)]);
  const rows = await q<Record<string, any>>(`select e.*, l.phone, l.email from conversion_events e left join leads l on l.id = e.lead_id
                                               where e.status = 'pending' order by e.event_time limit $1`, [limit]);
  let sent = 0, failed = 0;
  for (const r of rows) {
    try {
      // One event per request: Meta drops a whole batch when any one event in it is wrong.
      const body = crmEventBody({ eventName: r.event_name, eventTime: new Date(r.event_time), metaLeadId: r.meta_lead_id, phone: r.phone, email: r.email, testCode: s.meta.crmTestEventCode || undefined });
      await metaSendCrmEvent(ctx, s.meta.crmDatasetId, body);
      await q("update conversion_events set status = 'sent', sent_at = now(), attempts = attempts + 1, error = null where id = $1", [r.id]);
      sent++;
    } catch (e) {
      const tries = Number(r.attempts) + 1;
      await q("update conversion_events set attempts = $2, error = $3, status = $4 where id = $1",
        [r.id, tries, (e as Error).message.slice(0, 300), tries >= MAX_ATTEMPTS ? "failed" : "pending"]);
      failed++;
    }
  }
  return { sent, failed, skipped: skipped.length, off: false };
}

/** For Admin → Ads: how the sending is going. */
export async function conversionStats(q: Q) {
  const counts = await q<{ status: string; n: number }>(`select status, count(*)::int as n from conversion_events where created_at > now() - interval '30 days' group by status`);
  const [last] = await q<{ error: string; at: string }>(`select error, created_at as at from conversion_events where error is not null and status <> 'skipped' order by created_at desc limit 1`);
  const [lastSent] = await q<{ at: string }>(`select max(sent_at) as at from conversion_events`);
  return { last30: Object.fromEntries(counts.map((c) => [c.status, c.n])), lastError: last?.error ?? null, lastSentAt: lastSent?.at ?? null };
}
