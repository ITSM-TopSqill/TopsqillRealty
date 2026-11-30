import { Injectable, Inject, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businesses, businessListings } from "../db/schema";
import { newId } from "../common/ids";
import { fieldGroupForIndustry, validateListingFields, FIELD_GROUP_SCHEMAS } from "./listing-fields";
import { postActivity, businessListingActivityText } from "../feed/activity";

type CreateInput = { businessId: string; name: string; description?: string; fields: Record<string, unknown> };
type UpdateInput = { name?: string; description?: string; fields?: Record<string, unknown>; status?: "active" | "paused" | "draft" };

/**
 * A structured listing for a non-real-estate business - the generic-
 * business analogue of a real-estate listing. `fieldGroup` is fixed at
 * creation from the business's own industry (never chosen free-form), so
 * the fields a member fills in are always the right shape for what they
 * actually sell.
 */
@Injectable()
export class BusinessListingsService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(DB_READ) private readonly read: Database) {}

  async fieldsFor(userId: string, businessId: string) {
    const [biz] = await this.read.select().from(businesses).where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId))).limit(1);
    if (!biz) throw new NotFoundException("That business profile could not be found.");
    const group = fieldGroupForIndustry(biz.industryId);
    return { fieldGroup: group, fields: FIELD_GROUP_SCHEMAS[group] };
  }

  async create(userId: string, input: CreateInput) {
    const [biz] = await this.read.select().from(businesses).where(and(eq(businesses.id, input.businessId), eq(businesses.ownerId, userId))).limit(1);
    if (!biz) throw new NotFoundException("That business profile could not be found.");
    if (!input.name?.trim()) throw new BadRequestException("A name is needed for this listing.");

    const group = fieldGroupForIndustry(biz.industryId);
    const clean = validateListingFields(group, input.fields ?? {});

    const [row] = await this.db.insert(businessListings).values({
      id: newId(), businessId: biz.id, ownerId: userId, name: input.name.trim().slice(0, 160),
      fieldGroup: group, fields: clean as never, description: input.description?.trim().slice(0, 2000) || null,
    }).returning();
    await postActivity(this.db, { authorId: userId, kind: "business_listing", refId: row.id, body: businessListingActivityText(row, biz.name) });
    return row;
  }

  async list(userId: string, businessId?: string) {
    const where = businessId ? and(eq(businessListings.ownerId, userId), eq(businessListings.businessId, businessId)) : eq(businessListings.ownerId, userId);
    const rows = await this.read.select().from(businessListings).where(where).orderBy(desc(businessListings.createdAt));
    return { items: rows };
  }

  async get(userId: string, id: string) {
    const [row] = await this.read.select().from(businessListings).where(and(eq(businessListings.id, id), eq(businessListings.ownerId, userId))).limit(1);
    if (!row) throw new NotFoundException("That listing could not be found.");
    return row;
  }

  async update(userId: string, id: string, input: UpdateInput) {
    const row = await this.get(userId, id);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) {
      if (!input.name.trim()) throw new BadRequestException("A name is needed for this listing.");
      patch.name = input.name.trim().slice(0, 160);
    }
    if (input.description !== undefined) patch.description = input.description?.trim().slice(0, 2000) || null;
    if (input.status !== undefined) patch.status = input.status;
    if (input.fields !== undefined) patch.fields = validateListingFields(row.fieldGroup as never, input.fields);
    const [updated] = await this.db.update(businessListings).set(patch).where(eq(businessListings.id, id)).returning();
    return updated;
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.db.delete(businessListings).where(eq(businessListings.id, id));
    return { ok: true };
  }
}
