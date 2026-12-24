import { Injectable, Inject } from "@nestjs/common";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { DB_READ, type Database } from "../db/db.module";
import { users, jobs, jobApplications, requirements, businessRequirements, businesses, businessListings, listings, leads, connections, media } from "../db/schema";
import { MediaService } from "../media/media.service";
import { notBlockedWith } from "../account/blocks";
import { INDUSTRIES } from "../business/industries";
import { requirementSummaryLine } from "../business/requirement-fields";
import { rankJobs, rankBuyers, rankPeople } from "./home-rank";

/**
 * The home page's right column, worked out for one member: new enquiries,
 * jobs, buyers, how their own listings are doing and who to connect with.
 * Read on each visit (not cached), so a new enquiry shows straight away.
 */
@Injectable()
export class HomeService {
  constructor(@Inject(DB_READ) private readonly read: Database, private readonly mediaSvc: MediaService) {}

  async forYou(userId: string) {
    const [me] = await this.read.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!me) return { seller: false, enquiries: { total: 0, items: [] }, jobs: [], buyers: [], topListings: [], people: [] };

    const [myBusinesses, myProperty, myBizListings] = await Promise.all([
      this.read.select({ industryId: businesses.industryId }).from(businesses).where(eq(businesses.ownerId, userId)),
      this.read.select({ id: listings.id, name: listings.title, views: listings.viewCount }).from(listings)
        .where(and(eq(listings.ownerId, userId), eq(listings.status, "active"), eq(listings.hidden, false))),
      this.read.select({ id: businessListings.id, name: businessListings.name, views: businessListings.viewCount }).from(businessListings)
        .where(and(eq(businessListings.ownerId, userId), eq(businessListings.status, "active"))),
    ]);
    const mySectors = new Set<string>();
    for (const b of myBusinesses) { const s = INDUSTRIES.find((i) => i.id === b.industryId)?.sector; if (s) mySectors.add(s); }
    if (myProperty.length || me.type === "dealer" || me.type === "builder") mySectors.add("realty");
    const seller = me.type !== "buyer" || myBusinesses.length > 0 || myProperty.length > 0;

    const [enquiries, jobList, buyers, topListings, people] = await Promise.all([
      this.enquiries(userId),
      this.jobs(me),
      this.buyers(me, mySectors),
      this.topListings(userId, myProperty, myBizListings),
      this.people(me),
    ]);
    return { seller, enquiries, jobs: jobList, buyers, topListings, people };
  }

  /** Enquiries nobody has acted on yet, newest first. */
  private async enquiries(userId: string) {
    const mine = and(or(eq(leads.ownerId, userId), eq(leads.assigneeId, userId)), eq(leads.stage, "new"));
    const [rows, [count]] = await Promise.all([
      this.read.select({
        id: leads.id, name: leads.name, createdAt: leads.createdAt, detail: leads.sourceDetail,
        property: listings.title, businessListing: businessListings.name, business: businesses.name,
      }).from(leads)
        .leftJoin(listings, eq(listings.id, leads.listingId))
        .leftJoin(businessListings, eq(businessListings.id, leads.businessListingId))
        .leftJoin(businesses, eq(businesses.id, leads.businessId))
        .where(mine).orderBy(desc(leads.createdAt)).limit(3),
      this.read.select({ n: sql<number>`count(*)::int` }).from(leads).where(mine),
    ]);
    return {
      total: count?.n ?? 0,
      items: rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt, about: r.businessListing ?? r.property ?? r.business ?? r.detail ?? null })),
    };
  }

  /** Open jobs from others that I haven't applied to, ranked for me. */
  private async jobs(me: typeof users.$inferSelect) {
    const rows = await this.read.select({
      id: jobs.id, title: jobs.title, company: jobs.company, category: jobs.category, skills: jobs.skills,
      city: jobs.city, locality: jobs.locality, createdAt: jobs.createdAt,
    }).from(jobs).innerJoin(users, eq(users.id, jobs.ownerId))
      .where(and(
        eq(jobs.status, "open"), eq(users.status, "active"), sql`${jobs.ownerId} <> ${me.id}`,
        notBlockedWith(me.id, jobs.ownerId),
        sql`not exists (select 1 from ${jobApplications} a where a.job_id = ${jobs.id} and a.user_id = ${me.id})`,
        sql`not exists (select 1 from businesses b where b.id = ${jobs.businessId} and b.status <> 'active')`,
      ))
      .orderBy(desc(jobs.createdAt)).limit(200);
    return rankJobs(me, rows).slice(0, 3).map(({ job: { skills: _s, category: _c, ...j }, reason }) => ({ ...j, reason }));
  }

  /** Property and business requirements from others, those after what I sell first. */
  private async buyers(me: typeof users.$inferSelect, mySectors: Set<string>) {
    const [property, business] = await Promise.all([
      this.read.select({
        id: requirements.id, city: requirements.city, localities: requirements.localities, bhk: requirements.bhk, purpose: requirements.purpose,
        min: requirements.minPrice, max: requirements.maxPrice, createdAt: requirements.createdAt,
      }).from(requirements).innerJoin(users, eq(users.id, requirements.userId))
        .where(and(eq(requirements.status, "active"), sql`${requirements.expiresAt} > now()`, eq(users.status, "active"), sql`${requirements.userId} <> ${me.id}`, notBlockedWith(me.id, requirements.userId)))
        .orderBy(desc(requirements.createdAt)).limit(200),
      this.read.select({ r: businessRequirements }).from(businessRequirements).innerJoin(users, eq(users.id, businessRequirements.userId))
        .where(and(eq(businessRequirements.status, "active"), sql`${businessRequirements.expiresAt} > now()`, eq(businessRequirements.private, false), eq(users.status, "active"), sql`${businessRequirements.userId} <> ${me.id}`, notBlockedWith(me.id, businessRequirements.userId)))
        .orderBy(desc(businessRequirements.createdAt)).limit(200),
    ]);
    const all = [
      ...property.map((r) => ({
        id: r.id, sector: "realty", city: r.city as string | null, createdAt: r.createdAt, min: r.min, max: r.max, rent: r.purpose === "rent",
        title: `${r.bhk ? `${r.bhk} BHK ` : ""}in ${r.localities[0] ?? r.city}`, href: `/requirements/${r.id}`,
      })),
      ...business.map(({ r }) => ({
        id: r.id, sector: r.sector as string, city: r.city, createdAt: r.createdAt, min: r.minBudgetInr, max: r.maxBudgetInr, rent: false,
        title: requirementSummaryLine(r), href: `/requirements?sector=${r.sector}`,
      })),
    ];
    return rankBuyers(me.city, mySectors, all).slice(0, 3).map(({ buyer, sells }) => ({ ...buyer, sells }));
  }

  /** My live listings, those with the most enquiries this week (then views) first. */
  private async topListings(userId: string, property: { id: string; name: string; views: number }[], business: { id: string; name: string; views: number }[]) {
    if (!property.length && !business.length) return [];
    const rows = await this.read.select({ p: leads.listingId, b: leads.businessListingId, n: sql<number>`count(*)::int` }).from(leads)
      .where(and(eq(leads.ownerId, userId), sql`${leads.createdAt} > now() - interval '7 days'`))
      .groupBy(leads.listingId, leads.businessListingId);
    const count = new Map<string, number>();
    for (const r of rows) { const key = r.b ?? r.p; if (key) count.set(key, (count.get(key) ?? 0) + r.n); }
    return [
      ...property.map((l) => ({ ...l, href: `/listings/${l.id}` })),
      ...business.map((l) => ({ ...l, href: `/business-listings/${l.id}` })),
    ].map((l) => ({ ...l, enquiries: count.get(l.id) ?? 0 }))
      .sort((a, b) => b.enquiries - a.enquiries || b.views - a.views)
      .slice(0, 3);
  }

  /** Members I have no connection or invitation with yet. */
  private async people(me: typeof users.$inferSelect) {
    const rows = await this.read.select({
      id: users.id, name: users.name, type: users.type, headline: users.headline, city: users.city,
      specialties: users.specialties, interests: users.interests, kycVerified: users.kycVerified, avatarMediaId: users.avatarMediaId,
      connectionCount: users.connectionCount,
    }).from(users)
      .where(and(
        eq(users.status, "active"), sql`${users.id} <> ${me.id}`, notBlockedWith(me.id, users.id),
        sql`not exists (select 1 from ${connections} c where c.user_id = ${me.id} and c.peer_id = ${users.id})`,
      ))
      .orderBy(desc(users.createdAt)).limit(200);
    const top = rankPeople(me, rows).slice(0, 3);
    const ids = top.map((t) => t.person.avatarMediaId).filter(Boolean) as string[];
    const pics = ids.length ? await this.read.select().from(media).where(inArray(media.id, ids)) : [];
    const byId = new Map(pics.map((m) => [m.id, this.mediaSvc.publicView(m)]));
    return top.map(({ person: { specialties: _s, interests: _i, avatarMediaId, ...p }, local }) => ({ ...p, local, avatar: (avatarMediaId && byId.get(avatarMediaId)) || null }));
  }
}
