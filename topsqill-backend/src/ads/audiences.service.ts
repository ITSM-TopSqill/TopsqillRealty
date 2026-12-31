import { Injectable, Inject, BadRequestException, NotFoundException, ServiceUnavailableException, Logger } from "@nestjs/common";
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { queryOn, type Q } from "./db";
import { loadAds } from "./settings";
import { metaCtx, pointAt, advertiserOf, usesMain, ensureAccount } from "./meta-accounts";
import { hashContact, metaCreateFormDropoffs, metaCreateCustomerList, metaAudienceUpload, metaCreateLookalike, metaAudienceStatus, metaDeleteAudience, metaShareAudience, MetaError, type MetaCtx } from "./meta";

const STAGES = ["new", "contacted", "site_visit", "negotiation", "booked", "lost"] as const;
export type AudienceSource = { businessId?: string; stages?: string[]; qualifiedOnly?: boolean; campaignId?: string };
/** Meta won't deliver to, or build a lookalike from, fewer matched people than this. */
export const MIN_PEOPLE = 100;

/**
 * Audiences from a member's own leads, on Topsqill's Meta ad account. Contacts are normalised and
 * SHA-256 hashed here; raw phone numbers and emails never leave Topsqill. The member confirms the
 * people agreed to hear from them, and only their own campaigns can use the result.
 */
@Injectable()
export class AudiencesService {
  private readonly log = new Logger("audiences");
  private readonly q: Q;
  constructor(@Inject("PG_POOLS") pools: { writePool: Pool }) { this.q = queryOn(pools.writePool); }

  private async ctx() {
    const ctx = await metaCtx(await loadAds(this.q));
    if (!ctx) throw new ServiceUnavailableException("Audiences work once Topsqill's Facebook ads connection is set up.");
    return ctx;
  }

  /** The ad account a new audience belongs on: its business's own (the member's first business when none is named). */
  private async ctxFor(userId: string, businessId?: string | null) {
    const base = await this.ctx();
    const [b] = businessId ? [{ id: businessId }] : await this.q("select id from businesses where owner_id = $1 order by created_at limit 1", [userId]);
    const a = await advertiserOf(this.q, { business_id: b?.id, owner_id: userId });
    if (await usesMain(this.q, a)) return base;
    const acc = await ensureAccount(this.q, base, a).catch(() => { throw new ServiceUnavailableException("Facebook isn't set up for your business yet. Our team has been told; please try again later."); });
    return pointAt(base, acc.ad_account_id);
  }

  /** The leads an audience is built from: the member's own, with a phone or email, filtered as asked. */
  async contacts(userId: string, src: AudienceSource) {
    const where = ["owner_id = $1", "(coalesce(phone,'') <> '' or coalesce(email,'') <> '')"];
    const params: unknown[] = [userId];
    if (src.businessId) { params.push(src.businessId); where.push(`business_id = $${params.length}`); }
    if (src.stages?.length) { params.push(src.stages); where.push(`stage::text = any($${params.length})`); }
    if (src.qualifiedOnly) where.push("qualified");
    if (src.campaignId) { params.push(src.campaignId); where.push(`campaign_id = $${params.length}`); }
    const rows = await this.q<{ phone: string | null; email: string | null }>(`select phone, email from leads where ${where.join(" and ")}`, params);
    const seen = new Set<string>();
    const out: [string, string][] = [];
    for (const r of rows) {
      const h = hashContact(r);
      if (!h) continue;
      const k = h.join("|");
      if (!seen.has(k)) { seen.add(k); out.push(h); }
    }
    return out;
  }

  private clean(src: AudienceSource): AudienceSource {
    return {
      ...(src.businessId ? { businessId: String(src.businessId) } : {}),
      ...(src.stages?.length ? { stages: src.stages.filter((s) => (STAGES as readonly string[]).includes(s)) } : {}),
      ...(src.qualifiedOnly ? { qualifiedOnly: true } : {}),
      ...(src.campaignId ? { campaignId: String(src.campaignId) } : {}),
    };
  }

  private async assertOwnsBusiness(userId: string, businessId?: string) {
    if (!businessId) return;
    const [b] = await this.q("select id from businesses where id = $1 and owner_id = $2", [businessId, userId]);
    if (!b) throw new NotFoundException("That business isn't yours.");
  }

  /** How many usable contacts a choice of leads would give - shown before anything is created. */
  async preview(userId: string, src: AudienceSource) {
    const s = this.clean(src);
    await this.assertOwnsBusiness(userId, s.businessId);
    const n = (await this.contacts(userId, s)).length;
    return { people: n, enough: n >= MIN_PEOPLE, minimum: MIN_PEOPLE };
  }

  async list(userId: string, businessId?: string) {
    const rows = await this.q(`select id, name, kind, source, business_id as "businessId", status, people, error, meta_audience_id as "metaAudienceId",
                                      created_at as "createdAt", synced_at as "syncedAt"
                                 from ad_audiences where owner_id = $1 ${businessId ? "and (business_id = $2 or business_id is null)" : ""} order by created_at desc`,
      businessId ? [userId, businessId] : [userId]);
    // Audiences Meta is still building: ask once more how they're doing.
    const pending = rows.filter((r) => r.status === "processing" && r.metaAudienceId);
    if (pending.length) {
      const ctx = await metaCtx(await loadAds(this.q));
      if (ctx) {
        for (const r of pending) {
          try {
            const st = await metaAudienceStatus(ctx, r.metaAudienceId);
            if (st.ready) { r.status = "ready"; await this.q("update ad_audiences set status = 'ready', synced_at = now(), updated_at = now() where id = $1", [r.id]); }
          } catch (e) { this.log.warn(`audience ${r.id}: ${(e as Error).message}`); }
        }
      }
    }
    return { items: rows.map(({ metaAudienceId: _m, ...r }) => r), minimum: MIN_PEOPLE };
  }

  /** A customer list from the member's leads (hashed), created on Meta and filled straight away. */
  async create(userId: string, input: { name: string; source: AudienceSource; consent: boolean }) {
    if (!input.consent) throw new BadRequestException("Confirm these people gave you their details and agreed to hear from you.");
    const name = String(input.name ?? "").trim().slice(0, 120);
    if (!name) throw new BadRequestException("Name the audience.");
    const src = this.clean(input.source ?? {});
    await this.assertOwnsBusiness(userId, src.businessId);
    const rows = await this.contacts(userId, src);
    if (!rows.length) throw new BadRequestException("None of these leads has a phone number or email yet.");
    const ctx = await this.ctxFor(userId, src.businessId);
    const id = randomUUID();
    await this.q(`insert into ad_audiences (id, owner_id, business_id, name, kind, source, people, consent_at, ad_account_id) values ($1,$2,$3,$4,'customer_list',$5,$6, now(), $7)`,
      [id, userId, src.businessId ?? null, name, JSON.stringify(src), rows.length, ctx.adAccountId]);
    try {
      const made = await metaCreateCustomerList(ctx, `tsq ${id.slice(0, 8)} · ${name}`, "Topsqill member's own leads");
      await this.q("update ad_audiences set meta_audience_id = $2 where id = $1", [id, made.id]);
      await metaAudienceUpload(ctx, made.id, rows);
      await this.q("update ad_audiences set synced_at = now(), updated_at = now() where id = $1", [id]);
    } catch (e) {
      const msg = e instanceof MetaError ? e.message : "Couldn't create the audience on Facebook.";
      await this.q("update ad_audiences set status = 'failed', error = $2, updated_at = now() where id = $1", [id, msg.slice(0, 300)]);
      throw new BadRequestException(msg);
    }
    return { id, people: rows.length, enough: rows.length >= MIN_PEOPLE };
  }

  /** People most like an audience of the member's (1-10% of India). */
  async lookalike(userId: string, id: string, ratioPct: number) {
    const [o] = await this.q("select * from ad_audiences where id = $1 and owner_id = $2", [id, userId]);
    if (!o) throw new NotFoundException("Audience not found.");
    if (o.kind !== "customer_list" || !o.meta_audience_id) throw new BadRequestException("Lookalikes are made from one of your customer lists.");
    if (o.people < MIN_PEOPLE) throw new BadRequestException(`A lookalike needs at least ${MIN_PEOPLE} people in the list; this one has ${o.people}.`);
    const ratio = Math.min(Math.max(Math.round(Number(ratioPct) || 1), 1), 10);
    const ctx = pointAt(await this.ctx(), o.ad_account_id);
    const name = `People like "${o.name}" (${ratio}%)`.slice(0, 120);
    const made = await metaCreateLookalike(ctx, `tsq ${String(o.id).slice(0, 8)} · ${name}`, o.meta_audience_id, ratio)
      .catch((e) => { throw new BadRequestException(e instanceof MetaError ? e.message : "Couldn't create the lookalike on Facebook."); });
    const newId = randomUUID();
    await this.q(`insert into ad_audiences (id, owner_id, business_id, name, kind, source, meta_audience_id, synced_at, ad_account_id) values ($1,$2,$3,$4,'lookalike',$5,$6, now(), $7)`,
      [newId, userId, o.business_id, name, JSON.stringify({ originId: o.id, ratio }), made.id, ctx.adAccountId]);
    return { id: newId };
  }

  /**
   * Re-target warm people: everyone who opened this campaign's lead form but didn't send it, as an
   * audience for the member's next campaigns. Meta fills it from the last 90 days.
   */
  async fromFormDropoffs(userId: string, campaignId: string) {
    const [c] = await this.q("select id, name, business_id from campaigns where id = $1 and owner_id = $2", [campaignId, userId]);
    if (!c) throw new NotFoundException("Campaign not found.");
    const [d] = await this.q("select external, meta_ad_account_id, meta_page_id from campaign_deliveries where campaign_id = $1 and platform = 'meta' and external->>'formId' is not null order by created_at desc limit 1", [campaignId]);
    const formId = d?.external?.formId as string | undefined;
    if (!formId) throw new BadRequestException("This campaign has no Facebook/Instagram lead form to build from.");
    const [dup] = await this.q("select id from ad_audiences where owner_id = $1 and kind = 'form_dropoff' and source->>'formId' = $2 limit 1", [userId, formId]);
    if (dup) throw new BadRequestException("You already have this audience. Pick it under \"Your own audiences\" in your next campaign.");
    const ctx = pointAt(await this.ctx(), d.meta_ad_account_id, d.meta_page_id);
    const name = `Opened the form, didn't send: ${String(c.name).replace(/\s*\(copy\)\s*$/i, "")}`.slice(0, 120);
    const made = await metaCreateFormDropoffs(ctx, `tsq ${String(c.id).slice(0, 8)} · form drop-offs`, formId)
      .catch((e) => { throw new BadRequestException(e instanceof MetaError ? e.message : "Couldn't create the audience on Facebook."); });
    const id = randomUUID();
    await this.q(`insert into ad_audiences (id, owner_id, business_id, name, kind, source, meta_audience_id, synced_at, ad_account_id) values ($1,$2,$3,$4,'form_dropoff',$5,$6, now(), $7)`,
      [id, userId, c.business_id ?? null, name, JSON.stringify({ campaignId, formId }), made.id, ctx.adAccountId]);
    return { id, name };
  }

  /** Sends the list again from the current leads (new leads join, removed ones drop out). */
  async refresh(userId: string, id: string) {
    const [a] = await this.q("select * from ad_audiences where id = $1 and owner_id = $2", [id, userId]);
    if (!a) throw new NotFoundException("Audience not found.");
    if (a.kind !== "customer_list" || !a.meta_audience_id) throw new BadRequestException("Only customer lists can be refreshed; lookalikes follow their list.");
    const rows = await this.contacts(userId, a.source ?? {});
    if (!rows.length) throw new BadRequestException("None of these leads has a phone number or email any more.");
    const ctx = await this.ctx();
    await metaAudienceUpload(ctx, a.meta_audience_id, rows).catch((e) => { throw new BadRequestException(e instanceof MetaError ? e.message : "Couldn't update the audience."); });
    await this.q("update ad_audiences set people = $2, status = 'processing', error = null, synced_at = now(), updated_at = now() where id = $1", [id, rows.length]);
    return { people: rows.length };
  }

  async remove(userId: string, id: string) {
    const [a] = await this.q("select * from ad_audiences where id = $1 and owner_id = $2", [id, userId]);
    if (!a) throw new NotFoundException("Audience not found.");
    const [used] = await this.q(`select id from campaigns where owner_id = $1 and status in ('review','scheduled','active','paused')
                                   and (advanced->'audiences'->'include' ? $2 or advanced->'audiences'->'exclude' ? $2) limit 1`, [userId, id]);
    if (used) throw new BadRequestException("A campaign that's running or waiting uses this audience. End it first.");
    const [child] = await this.q("select id from ad_audiences where owner_id = $1 and source->>'originId' = $2 limit 1", [userId, id]);
    if (child) throw new BadRequestException("Delete the lookalikes made from this list first.");
    if (a.meta_audience_id) {
      const ctx = await metaCtx(await loadAds(this.q));
      if (ctx) await metaDeleteAudience(ctx, a.meta_audience_id).catch((e) => this.log.warn(`delete audience ${id}: ${(e as Error).message}`));
    }
    await this.q("delete from ad_audiences where id = $1", [id]);
    return { ok: true };
  }

  /**
   * The Meta audiences a campaign may use: only the campaign owner's own, ready ones. Under the
   * housing category Meta forbids lookalikes (included or excluded), so those are left out.
   */
  static async forCampaign(q: Q, ownerId: string, ids: { include?: string[]; exclude?: string[] } | undefined, housing: boolean, target?: MetaCtx) {
    const all = [...(ids?.include ?? []), ...(ids?.exclude ?? [])];
    if (!all.length) return { include: [], exclude: [] };
    const rows = await q<{ id: string; kind: string; meta_audience_id: string | null; status: string; ad_account_id: string | null }>(
      "select id, kind, meta_audience_id, status, ad_account_id from ad_audiences where owner_id = $1 and id = any($2)", [ownerId, all]);
    const ok = new Map(rows.filter((r) => r.meta_audience_id && r.status !== "failed" && !(housing && r.kind === "lookalike")).map((r) => [r.id, r.meta_audience_id!]));
    // An audience made on another of the member's ad accounts has to be shared with this one first.
    if (target) {
      const main = (await loadAds(q)).meta.adAccountId;
      for (const r of rows) if (ok.has(r.id) && (r.ad_account_id ?? main) !== target.adAccountId) await metaShareAudience(target, r.meta_audience_id!, target.adAccountId);
    }
    const pick = (xs?: string[]) => (xs ?? []).map((x) => ok.get(x)).filter(Boolean) as string[];
    return { include: pick(ids?.include), exclude: pick(ids?.exclude) };
  }
}
