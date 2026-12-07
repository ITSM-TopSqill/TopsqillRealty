import { Injectable, Inject, NotFoundException, ForbiddenException } from "@nestjs/common";
import { and, desc, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { leads, leadActivities, listings, users, businesses, businessListings } from "../db/schema";
import { campaigns, conversionEvents } from "../db/schema";
import { conversionFor } from "../ads/conversions";
import { realtyBusinessFor } from "../business/realty-business";
import { NotificationsService } from "../notifications/notifications.service";
import { CacheService } from "../redis/redis.module";
import { newId } from "../common/ids";
import { normalisePhone } from "../auth/phone";
import { scoreLead } from "./scoring";

const STAGES = ["new", "contacted", "site_visit", "negotiation", "booked", "lost"] as const;
export type Stage = (typeof STAGES)[number];
/** A business id, or "realestate" for the owner's leads with no business. */
export type LeadScope = string;

@Injectable()
export class LeadsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DB_READ) private readonly read: Database,
    private readonly notifs: NotificationsService,
    private readonly cache: CacheService,
  ) {}

  /**
   * The owner's team: accepted connections who work at the same agency.
   *
   * Agency is free text anyone can type, so on its own it proves nothing;
   * requiring an accepted connection means the owner chose each teammate.
   * Leads (and the buyer's phone number) only ever go to the owner or this team.
   * Sorted by id so round-robin assignment is stable.
   */
  async teamOf(ownerId: string): Promise<string[]> {
    const res = await this.read.execute(sql`
      select u.id
        from connections c
        join users o on o.id = c.user_id
        join users u on u.id = c.peer_id
       where c.user_id = ${ownerId} and c.status = 'accepted' and u.status = 'active'
         and nullif(btrim(o.agency), '') is not null
         and lower(btrim(u.agency)) = lower(btrim(o.agency))
       order by u.id
       limit 50`);
    const rows = (Array.isArray(res) ? res : res.rows) as unknown as { id: string }[];
    return rows.map((r) => r.id);
  }

  async isOnTeam(ownerId: string, userId: string): Promise<boolean> {
    return userId === ownerId || (await this.teamOf(ownerId)).includes(userId);
  }

  /**
   * Creates a lead, or merges into an existing one from the same phone number.
   * Without this, one buyer enquiring from three portals becomes three leads and
   * three phone calls, which is the fastest way to lose them.
   */
  async capture(ownerId: string, input: {
    name?: string; phone?: string; email?: string; source?: string; sourceDetail?: string;
    listingId?: string; city?: string; locality?: string; budgetMin?: number; budgetMax?: number;
    timeline?: string; note?: string; otpVerified?: boolean; externalId?: string; assigneeId?: string;
    businessId?: string; businessListingId?: string;
  }) {
    const phone = normalisePhone(input.phone ?? "") ?? undefined;
    // A lead that doesn't name a business is a real estate lead (property enquiry, portal, webhook, manual
    // entry on a real estate board): it belongs to the property's business, else the owner's real estate business.
    const propertyLead = !input.businessId;
    let listingPrice: number | undefined;
    let listingBusiness: string | null = null;
    if (input.listingId && propertyLead) {
      const [l] = await this.read.select({ priceInr: listings.priceInr, businessId: listings.businessId }).from(listings).where(eq(listings.id, input.listingId)).limit(1);
      listingPrice = l?.priceInr ?? undefined;
      listingBusiness = l?.businessId ?? null;
    }
    const businessId = input.businessId ?? listingBusiness ?? await realtyBusinessFor(this.db, ownerId, null, true);
    // Leads never merge across businesses: the same buyer enquiring two of an owner's businesses is two leads.
    const sameGroup = businessId ? eq(leads.businessId, businessId) : isNull(leads.businessId);
    const scored = scoreLead({ ...input, phone, listingPrice });

    // Same owner, same phone, seen in the last 90 days: treat it as a re-enquiry.
    if (phone) {
      const [existing] = await this.read.select().from(leads)
        .where(and(eq(leads.ownerId, ownerId), eq(leads.phone, phone), sameGroup,
          gte(leads.createdAt, new Date(Date.now() - 90 * 86400_000))))
        .orderBy(desc(leads.createdAt)).limit(1);
      if (existing) {
        await this.db.update(leads).set({
          score: Math.max(existing.score, scored.score),
          qualified: existing.qualified || scored.qualified,
          name: existing.name === "Unknown" && input.name ? input.name : existing.name,
          email: existing.email ?? input.email ?? null,
          listingId: existing.listingId ?? input.listingId ?? null,
          businessListingId: existing.businessListingId ?? input.businessListingId ?? null,
          stage: existing.stage === "lost" ? "new" : existing.stage,
          lastActivityAt: new Date(), updatedAt: new Date(),
        }).where(eq(leads.id, existing.id));
        await this.addActivity(existing.id, null, "system", `Enquired again via ${input.source ?? "another source"}`, { source: input.source, listingId: input.listingId });
        await this.notifs.create({
          userId: ownerId, kind: "lead", title: `${existing.name} enquired again`,
          body: `From ${input.source ?? "another source"}`, targetType: "lead", targetId: existing.id,
        });
        return { lead: existing, duplicate: true };
      }
    }

    const id = newId();
    const [row] = await this.db.insert(leads).values({
      id, ownerId, assigneeId: input.assigneeId ?? ownerId,
      name: input.name?.trim() || "Unknown", phone: phone ?? null, email: input.email ?? null,
      source: (input.source as never) ?? "other", sourceDetail: input.sourceDetail,
      listingId: propertyLead ? input.listingId ?? null : null, city: input.city, locality: input.locality,
      businessId, businessListingId: propertyLead ? null : input.businessListingId ?? null,
      budgetMin: input.budgetMin, budgetMax: input.budgetMax, note: input.note,
      otpVerified: !!input.otpVerified, externalId: input.externalId,
      score: scored.score, scoreReason: scored.reason, qualified: scored.qualified,
      lastActivityAt: new Date(),
    }).returning();

    await this.addActivity(id, null, "system", `Lead captured from ${input.source ?? "an unknown source"}`, { score: scored.score });
    if (input.listingId && propertyLead) await this.db.update(listings).set({ leadCount: sql`${listings.leadCount} + 1` }).where(eq(listings.id, input.listingId));
    await this.notifs.create({
      userId: input.assigneeId ?? ownerId, kind: "lead",
      title: scored.qualified ? `Qualified lead: ${row.name}` : `New lead: ${row.name}`,
      body: !propertyLead
        ? `${input.sourceDetail ?? "Business enquiry"}${input.note ? `: "${input.note.slice(0, 120)}"` : ""}`
        : `${input.source ?? "Enquiry"}${input.locality ? " | " + input.locality : ""} | score ${scored.score}`,
      targetType: "lead", targetId: id,
    });
    return { lead: row, duplicate: false };
  }

  /**
   * Which leads a board/stats call covers: one business (the caller must own it), the owner's real
   * estate group (leads with no business), or - with no scope - everything, exactly as before.
   */
  async scopeWhere(ownerId: string, scope?: LeadScope): Promise<SQL[]> {
    if (!scope) return [];
    // Old "realestate" links: the owner's real estate business (or the few leads not yet attached to one).
    if (scope === "realestate") {
      const re = await realtyBusinessFor(this.read, ownerId, null, false);
      return [re ? eq(leads.businessId, re) : isNull(leads.businessId)];
    }
    const [b] = await this.read.select({ id: businesses.id }).from(businesses)
      .where(and(eq(businesses.id, scope), eq(businesses.ownerId, ownerId))).limit(1);
    if (!b) throw new NotFoundException("That business profile could not be found.");
    return [eq(leads.businessId, scope)];
  }

  /** The CRM board: all stages in one query, grouped in memory. */
  async board(ownerId: string, assigneeId?: string, scope?: LeadScope) {
    const where = [eq(leads.ownerId, ownerId), ...(await this.scopeWhere(ownerId, scope))];
    if (assigneeId) where.push(eq(leads.assigneeId, assigneeId));
    const rows = await this.read.select({
      id: leads.id, name: leads.name, phone: leads.phone, stage: leads.stage, score: leads.score,
      qualified: leads.qualified, source: leads.source, listingId: leads.listingId, locality: leads.locality,
      businessId: leads.businessId, businessListingId: leads.businessListingId,
      budgetMax: leads.budgetMax, note: leads.note, createdAt: leads.createdAt, lastActivityAt: leads.lastActivityAt,
      assigneeId: leads.assigneeId, followupDraft: leads.followupDraft, followupRemindedAt: leads.followupRemindedAt,
    }).from(leads).where(and(...where)).orderBy(desc(leads.createdAt)).limit(500);

    const listingIds = [...new Set(rows.map((r) => r.listingId).filter(Boolean))] as string[];
    const blIds = [...new Set(rows.map((r) => r.businessListingId).filter(Boolean))] as string[];
    const [titles, blNames] = await Promise.all([
      listingIds.length ? this.read.select({ id: listings.id, title: listings.title }).from(listings).where(inArray(listings.id, listingIds)) : Promise.resolve([]),
      blIds.length ? this.read.select({ id: businessListings.id, title: businessListings.name }).from(businessListings).where(inArray(businessListings.id, blIds)) : Promise.resolve([]),
    ]);
    const titleById = new Map([...titles, ...blNames].map((t) => [t.id, t.title]));

    const columns: Record<string, unknown[]> = Object.fromEntries(STAGES.map((s) => [s, []]));
    for (const r of rows) {
      const ref = r.businessListingId ?? r.listingId;
      columns[r.stage].push({ ...r, listingTitle: ref ? titleById.get(ref) ?? null : null });
    }
    return { columns, total: rows.length };
  }

  /** Where a lead lives in My Business - used to resolve old /leads?lead= links. */
  async locate(userId: string, id: string) {
    const [row] = await this.read.select({ ownerId: leads.ownerId, assigneeId: leads.assigneeId, businessId: leads.businessId })
      .from(leads).where(eq(leads.id, id)).limit(1);
    if (!row) throw new NotFoundException("That lead could not be found.");
    if (row.ownerId !== userId && row.assigneeId !== userId) throw new ForbiddenException("This lead belongs to someone else.");
    return { id, businessId: row.businessId };
  }

  async stats(ownerId: string, scope?: LeadScope) {
    // Same ownership check board() uses; the raw-SQL parts below take the scope as a fragment.
    const scoped = await this.scopeWhere(ownerId, scope);
    const scopeSql = !scope ? sql`` : scope === "realestate" ? sql` and business_id is null` : sql` and business_id = ${scope}`;
    const scopeSqlL = !scope ? sql`` : scope === "realestate" ? sql` and l.business_id is null` : sql` and l.business_id = ${scope}`;
    return this.cache.wrap(`leadstats:${ownerId}:${scope ?? "all"}`, 60, async () => {
      const res = await this.read.execute(sql`
        select
          count(*) filter (where created_at > now() - interval '7 days')::int as "last7Days",
          count(*) filter (where qualified)::int                              as "qualified",
          count(*) filter (where stage = 'booked')::int                       as "booked",
          coalesce(round(avg(score)),0)::int                                  as "averageScore",
          count(*)::int                                                       as "total"
        from leads where owner_id = ${ownerId}${scopeSql}`);
      const row = (Array.isArray(res) ? res[0] : (res as any).rows[0]) ?? {};
      const bySource = await this.read.select({ source: leads.source, n: sql<number>`count(*)::int` })
        .from(leads).where(and(eq(leads.ownerId, ownerId), ...scoped)).groupBy(leads.source).orderBy(desc(sql`count(*)`));
      // First response: from a lead arriving to the first thing the team did
      // about it (a call, WhatsApp, email, note or stage change), last 90 days.
      const resp = await this.read.execute(sql`
        with firsts as (
          select l.id, l.created_at, min(a.created_at) as first_at
          from leads l
          left join lead_activities a on a.lead_id = l.id and a.actor_id is not null and a.created_at >= l.created_at
          where l.owner_id = ${ownerId}${scopeSqlL} and l.created_at > now() - interval '90 days'
          group by l.id, l.created_at
        )
        select
          round(percentile_cont(0.5) within group (order by extract(epoch from first_at - created_at) / 60))::int as "medianMinutes",
          count(*) filter (where first_at is not null)::int as "responded",
          count(*) filter (where first_at is not null and first_at - created_at <= interval '1 hour')::int as "withinHour",
          count(*) filter (where first_at is null)::int as "waiting",
          count(*)::int as "recent"
        from firsts`);
      const r = (Array.isArray(resp) ? resp[0] : (resp as any).rows[0]) ?? {};
      // Cost per lead: what campaigns spent, over the leads they brought.
      const [spend] = await this.read.select({
        spend: sql<number>`coalesce(sum(${campaigns.spendInr}), 0)::bigint`,
        budget: sql<number>`coalesce(sum(${campaigns.budgetInr}) filter (where ${campaigns.status} <> 'draft'), 0)::bigint`,
        leads: sql<number>`coalesce(sum(${campaigns.leadsCount}), 0)::int`,
        qualified: sql<number>`coalesce(sum(${campaigns.qualifiedCount}), 0)::int`,
      }).from(campaigns).where(and(eq(campaigns.ownerId, ownerId), scope && scope !== "realestate" ? sql`false` : sql`true`));
      const spent = Number(spend?.spend ?? 0), campaignLeads = Number(spend?.leads ?? 0), qualifiedLeads = Number(spend?.qualified ?? 0);
      return {
        ...row, bySource,
        response: {
          medianMinutes: r.medianMinutes ?? null,
          withinHourPct: r.responded ? Math.round((r.withinHour / r.recent) * 100) : null,
          waiting: r.waiting ?? 0,
        },
        cost: {
          spendInr: spent,
          perLead: campaignLeads ? Math.round(spent / campaignLeads) : null,
          perQualifiedLead: qualifiedLeads ? Math.round(spent / qualifiedLeads) : null,
          campaignLeads,
        },
      };
    });
  }

  async get(userId: string, id: string) {
    const [row] = await this.read.select().from(leads).where(eq(leads.id, id)).limit(1);
    if (!row) throw new NotFoundException("That lead could not be found.");
    if (row.ownerId !== userId && row.assigneeId !== userId) throw new ForbiddenException("This lead isn’t yours.");
    const activities = await this.read.select().from(leadActivities)
      .where(eq(leadActivities.leadId, id)).orderBy(desc(leadActivities.createdAt)).limit(50);
    return { ...row, activities };
  }

  async setStage(userId: string, id: string, stage: Stage) {
    const lead = await this.get(userId, id);
    await this.db.update(leads).set({ stage, lastActivityAt: new Date(), updatedAt: new Date() }).where(eq(leads.id, id));
    await this.addActivity(id, userId, "stage", `Moved from ${lead.stage.replace("_", " ")} to ${stage.replace("_", " ")}`);
    // A lead from a Facebook/Instagram form: tell Meta it reached this stage (sent by the worker).
    const conv = conversionFor(lead, stage);
    if (conv) await this.db.insert(conversionEvents).values(conv).onConflictDoNothing().catch(() => null);
    await this.cache.invalidate(`leadstats:${lead.ownerId}`);
    return { ok: true, stage };
  }

  async assign(userId: string, id: string, assigneeId: string) {
    const lead = await this.get(userId, id);
    if (lead.ownerId !== userId) throw new ForbiddenException("Only the lead owner can reassign it.");
    if (!(await this.isOnTeam(lead.ownerId, assigneeId))) {
      throw new ForbiddenException("Leads can only be assigned to connected teammates at your agency.");
    }
    await this.db.update(leads).set({ assigneeId, updatedAt: new Date() }).where(eq(leads.id, id));
    const [who] = await this.read.select({ name: users.name }).from(users).where(eq(users.id, assigneeId)).limit(1);
    await this.addActivity(id, userId, "system", `Assigned to ${who?.name ?? "a colleague"}`);
    await this.notifs.create({ userId: assigneeId, kind: "lead", title: `A lead was assigned to you: ${lead.name}`, targetType: "lead", targetId: id });
    return { ok: true };
  }

  async addActivity(leadId: string, actorId: string | null, kind: string, body?: string, meta?: Record<string, unknown>) {
    const [row] = await this.db.insert(leadActivities).values({ id: newId(), leadId, actorId, kind, body, meta }).returning();
    await this.db.update(leads).set({ lastActivityAt: new Date() }).where(eq(leads.id, leadId));
    return row;
  }

  async note(userId: string, id: string, body: string, kind = "note") {
    await this.get(userId, id);
    return this.addActivity(id, userId, kind, body);
  }

  async setContact(userId: string, id: string, contact: { name?: string; phone?: string; email?: string }) {
    const lead = await this.get(userId, id);
    const name = contact.name?.trim().slice(0, 120) || undefined;
    const phone = contact.phone?.trim() || undefined;
    const email = contact.email?.trim().toLowerCase() || undefined;
    if (!name && !phone && !email) return { ok: true };
    await this.db.update(leads)
      .set({ ...(name ? { name } : {}), ...(phone ? { phone } : {}), ...(email ? { email } : {}), updatedAt: new Date() })
      .where(eq(leads.id, id));
    const added = [phone && !lead.phone ? "phone" : null, email && !lead.email ? "email" : null].filter(Boolean);
    if (added.length) await this.addActivity(id, userId, "system", `Added ${added.join(" and ")}`);
    return { ok: true };
  }

  /** Only the lead's owner can delete it (an assignee can't), with its whole history. */
  async remove(userId: string, id: string) {
    const [row] = await this.read.select({ ownerId: leads.ownerId, campaignId: leads.campaignId }).from(leads).where(eq(leads.id, id)).limit(1);
    if (!row) throw new NotFoundException("That lead could not be found.");
    if (row.ownerId !== userId) throw new ForbiddenException("Only the lead's owner can delete it.");
    await this.db.transaction(async (tx) => {
      await tx.delete(leadActivities).where(eq(leadActivities.leadId, id));
      await tx.delete(leads).where(eq(leads.id, id));
      // The campaign's lead counts (and cost per lead) must not keep a deleted lead.
      if (row.campaignId) {
        await tx.update(campaigns).set({
          leadsCount: sql`(select count(*) from leads where campaign_id = ${row.campaignId})::int`,
          qualifiedCount: sql`(select count(*) filter (where qualified) from leads where campaign_id = ${row.campaignId})::int`,
        }).where(eq(campaigns.id, row.campaignId));
      }
    });
    return { ok: true };
  }
}
