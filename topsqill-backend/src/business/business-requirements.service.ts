import { Injectable, Inject, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businessRequirements, businesses, businessListings } from "../db/schema";
import { newId, encodeCursor, decodeCursor } from "../common/ids";
import { postActivity, businessRequirementActivityText } from "../feed/activity";
import { removePostsAbout } from "../feed/remove-posts";
import { INDUSTRIES, type Sector } from "./industries";
import { requirementFieldsFor, validateRequirementFields, requirementSummaryLine } from "./requirement-fields";
import { NotificationsService } from "../notifications/notifications.service";

type CreateInput = {
  sector: Sector; fields: Record<string, unknown>; city?: string; minBudgetInr?: number; maxBudgetInr?: number; timeline?: string; note?: string;
};
type PublicListInput = { sector?: Sector; cursor?: string; limit?: number };

/** How many of the sector's own top businesses (by active listing count) get notified about a new requirement. */
const NOTIFY_TOP_N = 5;

/**
 * A buyer's posted need for anything other than real estate - the generic-
 * business analogue of RequirementsService. No listing-matching engine here
 * (that's real estate's own `matching.ts`, built around BHK/city/price bands
 * that don't generalize): instead, the sector's own top businesses are
 * notified directly when a requirement comes in, the same way a dealer
 * watches the real-estate requirements board for a fit.
 */
@Injectable()
export class BusinessRequirementsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DB_READ) private readonly read: Database,
    private readonly notifs: NotificationsService,
  ) {}

  fieldsFor(sector: Sector) {
    return requirementFieldsFor(sector);
  }

  async create(userId: string, input: CreateInput) {
    if (!INDUSTRIES.some((i) => i.sector === input.sector)) throw new BadRequestException("Pick a sector from the list.");
    const { fieldGroup } = requirementFieldsFor(input.sector);
    const clean = validateRequirementFields(fieldGroup, input.fields ?? {});
    if (input.minBudgetInr !== undefined && input.maxBudgetInr !== undefined && input.minBudgetInr > input.maxBudgetInr) {
      throw new BadRequestException("The minimum budget is higher than the maximum.");
    }

    const [row] = await this.db.insert(businessRequirements).values({
      id: newId(), userId, sector: input.sector, fieldGroup, fields: clean as never,
      city: input.city?.trim().slice(0, 120) || null,
      minBudgetInr: input.minBudgetInr && input.minBudgetInr > 0 ? Math.round(input.minBudgetInr) : null,
      maxBudgetInr: input.maxBudgetInr && input.maxBudgetInr > 0 ? Math.round(input.maxBudgetInr) : null,
      timeline: input.timeline?.slice(0, 32) || null,
      note: input.note?.trim().slice(0, 1000) || null,
    }).returning();

    await postActivity(this.db, { authorId: userId, kind: "business_requirement", refId: row.id, body: businessRequirementActivityText(row) });
    await this.notifyTopBusinesses(row).catch(() => null);
    return row;
  }

  /** The sector's own top businesses by active listing count (ties broken by newest) - never the requirement's own poster. */
  private async notifyTopBusinesses(row: typeof businessRequirements.$inferSelect) {
    const industryIds = INDUSTRIES.filter((i) => i.sector === row.sector).map((i) => i.id);
    if (!industryIds.length) return;
    const top = await this.read
      .select({ ownerId: businesses.ownerId, name: businesses.name, listingCount: sql<number>`count(${businessListings.id})`.mapWith(Number) })
      .from(businesses)
      .leftJoin(businessListings, and(eq(businessListings.businessId, businesses.id), eq(businessListings.status, "active")))
      .where(and(inArray(businesses.industryId, industryIds), eq(businesses.status, "active")))
      .groupBy(businesses.id)
      .orderBy(desc(sql`count(${businessListings.id})`), desc(businesses.createdAt))
      .limit(NOTIFY_TOP_N);

    const summary = requirementSummaryFor(row);
    const seen = new Set<string>();
    const batch = top.filter((b) => b.ownerId !== row.userId && !seen.has(b.ownerId) && seen.add(b.ownerId)).map((b) => ({
      userId: b.ownerId, kind: "lead" as const, title: "A buyer is looking for what you sell",
      body: summary, targetType: "business_requirement", targetId: row.id,
    }));
    if (batch.length) await this.notifs.createMany(batch);
  }

  async publicList(input: PublicListInput) {
    const limit = Math.min(Math.max(input.limit ?? 24, 1), 50);
    const cursor = decodeCursor(input.cursor);
    const conditions = [eq(businessRequirements.status, "active")];
    if (input.sector) conditions.push(eq(businessRequirements.sector, input.sector));
    if (cursor) conditions.push(or(lt(businessRequirements.createdAt, new Date(cursor.t)), and(eq(businessRequirements.createdAt, new Date(cursor.t)), lt(businessRequirements.id, cursor.id)))!);

    const rows = await this.read.select().from(businessRequirements).where(and(...conditions))
      .orderBy(desc(businessRequirements.createdAt), desc(businessRequirements.id)).limit(limit + 1);
    const page = rows.slice(0, limit);
    const items = page.map((r) => ({ ...r, summary: requirementSummaryFor(r) }));
    const last = rows[limit - 1];
    return { items, nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null };
  }

  async mine(userId: string) {
    const rows = await this.read.select().from(businessRequirements).where(eq(businessRequirements.userId, userId)).orderBy(desc(businessRequirements.createdAt));
    return { items: rows.map((r) => ({ ...r, summary: requirementSummaryFor(r) })) };
  }

  private async owned(userId: string, id: string) {
    const [row] = await this.read.select().from(businessRequirements).where(and(eq(businessRequirements.id, id), eq(businessRequirements.userId, userId))).limit(1);
    if (!row) throw new NotFoundException("That requirement could not be found.");
    return row;
  }

  /** The poster edits their requirement: only the fields sent change, checked the same way as when it was posted. */
  async update(userId: string, id: string, input: Partial<Omit<CreateInput, "sector">> & { status?: "active" | "closed" }) {
    const row = await this.owned(userId, id);
    const patch: Partial<typeof businessRequirements.$inferInsert> = { updatedAt: new Date() };
    if (input.fields !== undefined) patch.fields = validateRequirementFields(row.fieldGroup as Parameters<typeof validateRequirementFields>[0], input.fields) as never;
    if (input.city !== undefined) patch.city = input.city.trim().slice(0, 120) || null;
    if (input.minBudgetInr !== undefined) patch.minBudgetInr = input.minBudgetInr > 0 ? Math.round(input.minBudgetInr) : null;
    if (input.maxBudgetInr !== undefined) patch.maxBudgetInr = input.maxBudgetInr > 0 ? Math.round(input.maxBudgetInr) : null;
    if (input.timeline !== undefined) patch.timeline = input.timeline.slice(0, 32) || null;
    if (input.note !== undefined) patch.note = input.note.trim().slice(0, 1000) || null;
    if (input.status !== undefined) patch.status = input.status;
    const min = patch.minBudgetInr !== undefined ? patch.minBudgetInr : row.minBudgetInr;
    const max = patch.maxBudgetInr !== undefined ? patch.maxBudgetInr : row.maxBudgetInr;
    if (min && max && min > max) throw new BadRequestException("The minimum budget is higher than the maximum.");
    const [updated] = await this.db.update(businessRequirements).set(patch).where(eq(businessRequirements.id, id)).returning();
    return { ...updated, summary: requirementSummaryFor(updated) };
  }

  async close(userId: string, id: string) {
    await this.update(userId, id, { status: "closed" });
    return { ok: true };
  }

  /** Gone for good, with the wall post that announced it. */
  async remove(userId: string, id: string) {
    await this.owned(userId, id);
    await this.db.transaction(async (tx) => {
      await removePostsAbout(tx, "business_requirement", [id]);
      await tx.delete(businessRequirements).where(eq(businessRequirements.id, id));
    });
    return { ok: true };
  }
}

const requirementSummaryFor = requirementSummaryLine;
