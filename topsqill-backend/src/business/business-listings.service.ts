import { Injectable, Inject, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businesses, businessListings, media } from "../db/schema";
import { newId, encodeCursor, decodeCursor } from "../common/ids";
import { fieldGroupForIndustry, fieldGroupForSector, filterableFieldsFor, validateListingFields, FIELD_GROUP_SCHEMAS, businessListingSummaryLine, type FieldGroup } from "./listing-fields";
import { postActivity, businessListingActivityText } from "../feed/activity";
import { removePostsAbout } from "../feed/remove-posts";
import { INDUSTRIES, type Sector } from "./industries";
import { MediaService } from "../media/media.service";

type CreateInput = { businessId: string; name: string; description?: string; fields: Record<string, unknown>; mediaIds?: string[] };
type UpdateInput = { name?: string; description?: string; fields?: Record<string, unknown>; status?: "active" | "paused" | "draft"; mediaIds?: string[] };
type PublicListInput = { sector?: Sector; businessId?: string; q?: string; cursor?: string; limit?: number; field?: string; value?: string; minPrice?: number; maxPrice?: number };

/**
 * A structured listing for a non-real-estate business - the generic-
 * business analogue of a real-estate listing. `fieldGroup` is fixed at
 * creation from the business's own industry (never chosen free-form), so
 * the fields a member fills in are always the right shape for what they
 * actually sell.
 */
@Injectable()
export class BusinessListingsService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(DB_READ) private readonly read: Database, private readonly mediaSvc: MediaService) {}

  /** Only photos/videos this user actually owns, and never a private file - same rule real estate listings use. */
  private async ownMedia(userId: string, requested: string[]) {
    if (!requested.length) return [];
    const owned = await this.read.select({ id: media.id, ownerId: media.ownerId, groupName: media.groupName }).from(media).where(inArray(media.id, requested));
    const allowed = new Set(owned.filter((m) => m.ownerId === userId && m.groupName !== "private").map((m) => m.id));
    return [...new Set(requested.filter((m) => allowed.has(m)))].slice(0, 10);
  }

  /** Buyers judge a listing by its photos: a listing needs at least one (a video alone isn't enough). */
  private async assertHasPhoto(mediaIds: string[]) {
    const kinds = mediaIds.length ? await this.read.select({ kind: media.kind }).from(media).where(inArray(media.id, mediaIds)) : [];
    if (!kinds.some((k) => k.kind === "image")) throw new BadRequestException("Add at least one photo - buyers skip listings without one.");
  }

  private async coversFor(ids: string[]) {
    const map = new Map<string, unknown>();
    if (!ids.length) return map;
    const rows = await this.read.select().from(media).where(inArray(media.id, ids));
    for (const m of rows) map.set(m.id, this.mediaSvc.publicView(m));
    return map;
  }

  /** The filter chips worth showing for one sector's listings (select fields + whether there's a price to range-filter). Public, no ownership involved - this is just the schema. */
  filtersFor(sector: Sector) {
    const group = fieldGroupForSector(sector);
    return { fieldGroup: group, ...filterableFieldsFor(group) };
  }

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
    const mediaIds = await this.ownMedia(userId, input.mediaIds ?? []);
    await this.assertHasPhoto(mediaIds);

    const [row] = await this.db.insert(businessListings).values({
      id: newId(), businessId: biz.id, ownerId: userId, name: input.name.trim().slice(0, 160),
      fieldGroup: group, fields: clean as never, description: input.description?.trim().slice(0, 2000) || null,
      mediaIds,
    }).returning();
    await postActivity(this.db, { authorId: userId, kind: "business_listing", refId: row.id, body: businessListingActivityText(row, biz.name), mediaIds: mediaIds.slice(0, 1) });
    return row;
  }

  async list(userId: string, businessId?: string) {
    const where = businessId ? and(eq(businessListings.ownerId, userId), eq(businessListings.businessId, businessId)) : eq(businessListings.ownerId, userId);
    const rows = await this.read.select().from(businessListings).where(where).orderBy(desc(businessListings.createdAt));
    const covers = await this.coversFor(rows.map((r) => r.mediaIds?.[0]).filter(Boolean) as string[]);
    return { items: rows.map((r) => ({ ...r, cover: r.mediaIds?.[0] ? covers.get(r.mediaIds[0]) ?? null : null })) };
  }

  async get(userId: string, id: string) {
    const [row] = await this.read.select().from(businessListings).where(and(eq(businessListings.id, id), eq(businessListings.ownerId, userId))).limit(1);
    if (!row) throw new NotFoundException("That listing could not be found.");
    return row;
  }

  /**
   * One listing's own public page: its photos, every field labelled the way the listing form labels it,
   * and the business behind it. Only a live listing of a live business is public; its owner can always see it.
   */
  async publicGet(id: string, userId?: string) {
    const [row] = await this.read.select({ listing: businessListings, business: businesses }).from(businessListings)
      .innerJoin(businesses, eq(businesses.id, businessListings.businessId)).where(eq(businessListings.id, id)).limit(1);
    const isOwner = !!row && !!userId && row.listing.ownerId === userId;
    if (!row || (!isOwner && (row.listing.status !== "active" || row.business.status !== "active"))) {
      throw new NotFoundException("That listing could not be found.");
    }
    const { listing: l, business: b } = row;
    const schema = FIELD_GROUP_SCHEMAS[l.fieldGroup as keyof typeof FIELD_GROUP_SCHEMAS] ?? [];
    const details = schema
      .filter((f) => l.fields?.[f.key] !== undefined && l.fields?.[f.key] !== null && l.fields?.[f.key] !== "")
      .map((f) => ({ key: f.key, label: f.label.replace(/\s*\(.*\)\s*$/, ""), type: f.type, value: l.fields[f.key] }));
    // The business's other live listings, for "More from this business".
    const others = await this.read.select().from(businessListings)
      .where(and(eq(businessListings.businessId, b.id), eq(businessListings.status, "active")))
      .orderBy(desc(businessListings.createdAt)).limit(7);
    const more = others.filter((o) => o.id !== l.id).slice(0, 6);

    const mediaIds = [...new Set([...(l.mediaIds ?? []), ...(b.mediaIds ?? []), ...more.map((o) => o.mediaIds?.[0]).filter(Boolean) as string[]])];
    const mediaRows = mediaIds.length ? await this.read.select().from(media).where(inArray(media.id, mediaIds)) : [];
    const byId = new Map(mediaRows.map((m) => [m.id, this.mediaSvc.publicView(m)]));
    const pick = (ids: string[] | null | undefined) => (ids ?? []).map((m) => byId.get(m)).filter(Boolean);
    const industry = INDUSTRIES.find((i) => i.id === b.industryId);
    return {
      id: l.id, name: l.name, description: l.description, fieldGroup: l.fieldGroup, status: l.status, createdAt: l.createdAt,
      summary: businessListingSummaryLine(l), details, fields: l.fields, media: pick(l.mediaIds), isOwner,
      business: {
        id: b.id, name: b.name, city: b.city, address: b.address, description: b.description, products: b.products,
        website: b.website, foundedYear: b.foundedYear, registrationNo: b.registrationNo,
        industryLabel: industry?.label ?? null, status: b.status,
        // The business's own photos stand in when a listing has none of its own (older listings).
        media: pick(b.mediaIds), cover: b.mediaIds?.[0] ? byId.get(b.mediaIds[0]) ?? null : null,
      },
      more: more.map((o) => ({
        id: o.id, name: o.name, fieldGroup: o.fieldGroup, fields: o.fields, description: o.description, createdAt: o.createdAt,
        businessId: b.id, businessName: b.name, industryId: b.industryId, summary: businessListingSummaryLine(o),
        cover: o.mediaIds?.[0] ? byId.get(o.mediaIds[0]) ?? null : null,
      })),
    };
  }

  async update(userId: string, id: string, input: UpdateInput) {
    const row = await this.get(userId, id);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) {
      if (!input.name.trim()) throw new BadRequestException("A name is needed for this listing.");
      patch.name = input.name.trim().slice(0, 160);
    }
    if (input.description !== undefined) patch.description = input.description?.trim().slice(0, 2000) || null;
    if (input.status === "active" && row.status !== "active") {
      const merged = { ...(row.fields ?? {}), ...(input.fields ?? {}) } as Record<string, unknown>;
      validateListingFields(row.fieldGroup as FieldGroup, merged);
      const priced = merged.priceType === "fixed" || merged.priceType === "starting_from";
      if (priced && (merged.priceInr === undefined || merged.priceInr === null || merged.priceInr === "")) {
        throw new BadRequestException("Add a price: fixed and starting-from listings need an amount, or choose quote on request.");
      }
      await this.assertHasPhoto(input.mediaIds ?? row.mediaIds ?? []);
    }
    if (input.status !== undefined) patch.status = input.status;
    if (input.fields !== undefined) patch.fields = validateListingFields(row.fieldGroup as never, input.fields);
    if (input.mediaIds !== undefined) {
      patch.mediaIds = await this.ownMedia(userId, input.mediaIds);
      await this.assertHasPhoto(patch.mediaIds as string[]);
    }
    const [updated] = await this.db.update(businessListings).set(patch).where(eq(businessListings.id, id)).returning();
    return updated;
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.db.transaction(async (tx) => {
      await removePostsAbout(tx, "business_listing", [id]);
      await tx.delete(businessListings).where(eq(businessListings.id, id));
    });
    return { ok: true };
  }

  /** Counts one opening of a live listing's public page. The owner's own visits don't count. */
  async recordView(id: string, viewerId?: string) {
    await this.db.execute(sql`update business_listings set view_count = view_count + 1
      where id = ${id} and status = 'active' ${viewerId ? sql`and owner_id <> ${viewerId}` : sql``}`);
    return { ok: true };
  }

  /**
   * Public, cross-account browsing: every active listing from every business,
   * with its own business name - not scoped to one owner. A visitor filters
   * by sector, the same way real estate search filters by city, rather than
   * having to already know which business to look at. Never shows a listing
   * that isn't 'active' (a draft or paused one stays private to its owner).
   */
  async publicList(input: PublicListInput) {
    const limit = Math.min(Math.max(input.limit ?? 24, 1), 50);
    const cursor = decodeCursor(input.cursor);
    const conditions = [eq(businessListings.status, "active"), eq(businesses.status, "active")];
    if (input.businessId) conditions.push(eq(businessListings.businessId, input.businessId));
    if (input.sector) {
      const ids = INDUSTRIES.filter((i) => i.sector === input.sector).map((i) => i.id);
      conditions.push(inArray(businesses.industryId, ids));

      // Field/price filters only make sense once a sector pins down a single field group -
      // and only ever against a field that group's own schema actually defines.
      const { selects, priceKey } = filterableFieldsFor(fieldGroupForSector(input.sector));
      if (input.field && input.value) {
        const def = selects.find((f) => f.key === input.field);
        if (def?.options?.includes(input.value)) conditions.push(sql`${businessListings.fields}->>${input.field} = ${input.value}`);
      }
      if (priceKey && (input.minPrice !== undefined || input.maxPrice !== undefined)) {
        if (input.minPrice !== undefined) conditions.push(sql`(${businessListings.fields}->>${priceKey})::numeric >= ${input.minPrice}`);
        if (input.maxPrice !== undefined) conditions.push(sql`(${businessListings.fields}->>${priceKey})::numeric <= ${input.maxPrice}`);
      }
    }
    if (input.q?.trim()) conditions.push(sql`${businessListings.name} ilike ${`%${input.q.trim().slice(0, 100)}%`}`);
    if (cursor) conditions.push(or(lt(businessListings.createdAt, new Date(cursor.t)), and(eq(businessListings.createdAt, new Date(cursor.t)), lt(businessListings.id, cursor.id)))!);

    const rows = await this.read.select({
      id: businessListings.id, name: businessListings.name, fieldGroup: businessListings.fieldGroup, fields: businessListings.fields,
      description: businessListings.description, createdAt: businessListings.createdAt, mediaIds: businessListings.mediaIds,
      businessId: businesses.id, businessName: businesses.name, industryId: businesses.industryId,
    }).from(businessListings).innerJoin(businesses, eq(businesses.id, businessListings.businessId))
      .where(and(...conditions)).orderBy(desc(businessListings.createdAt), desc(businessListings.id)).limit(limit + 1);

    const page = rows.slice(0, limit);
    const covers = await this.coversFor(page.map((r) => r.mediaIds?.[0]).filter(Boolean) as string[]);
    const items = page.map((r) => ({ ...r, summary: businessListingSummaryLine(r), cover: r.mediaIds?.[0] ? covers.get(r.mediaIds[0]) ?? null : null }));
    const last = rows[limit - 1];
    return { items, nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null };
  }
}
