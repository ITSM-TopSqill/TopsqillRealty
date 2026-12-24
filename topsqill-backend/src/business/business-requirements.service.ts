import { Injectable, Inject, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { ClaudeService } from "../ai/claude.service";
import { MessagingService } from "../messaging/messaging.service";
import { pickBusinesses, cityKey, PRIVATE_SECTORS, type Candidate } from "./requirement-matching";
import { guessIndustries, understandPrompt } from "./requirement-understand";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businessRequirements, businesses } from "../db/schema";
import { newId, encodeCursor, decodeCursor } from "../common/ids";
import { postActivity, businessRequirementActivityText } from "../feed/activity";
import { removePostsAbout } from "../feed/remove-posts";
import { INDUSTRIES, industryById, type Sector } from "./industries";
import { requirementFieldsFor, validateRequirementFields, requirementSummaryLine } from "./requirement-fields";
import { NotificationsService } from "../notifications/notifications.service";

type CreateInput = {
  sector?: Sector; fields?: Record<string, unknown>; city?: string;
  industryId?: string; need?: string; speciality?: string; area?: string; lat?: number; lng?: number; minBudgetInr?: number; maxBudgetInr?: number; timeline?: string; note?: string;
};
type PublicListInput = { sector?: Sector; city?: string; cursor?: string; limit?: number };

/** The one field each kind of requirement can't do without: what is needed. */
const NEED_KEY: Record<string, string> = {
  product: "category", project_service: "whatYouNeed", course: "courseOrProgram",
  appointment: "serviceNeeded", vehicle: "vehicleType", booking: "eventOrBookingType",
};
const UNDERSTAND_PER_DAY = 50;

/**
 * A buyer's posted need for anything other than real estate. They type it in
 * their own words; AI picks the kind of business, and businesses of that kind
 * near them are told (see requirement-matching.ts).
 */
@Injectable()
export class BusinessRequirementsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DB_READ) private readonly read: Database,
    private readonly notifs: NotificationsService,
    private readonly claude: ClaudeService,
    private readonly messaging: MessagingService,
  ) {}

  private understood = new Map<string, { day: string; n: number }>();

  /** Reads "I need a dentist near Sector 56 Gurgaon" into a kind of business, place and timing. Saves nothing. */
  async understand(userId: string, text: string) {
    const typed = text.trim();
    if (typed.length < 3) throw new BadRequestException("Tell us what you need in a few words.");
    const day = new Date().toISOString().slice(0, 10);
    const used = this.understood.get(userId);
    const n = used?.day === day ? used.n + 1 : 1;
    this.understood.set(userId, { day, n });
    const words = guessIndustries(typed);
    const data: Record<string, unknown> = n > UNDERSTAND_PER_DAY ? {} : (await this.claude.json<Record<string, unknown>>(
      understandPrompt(typed), () => ({}), { userId, feature: "business-discovery", effort: "low", maxTokens: 400 },
    )).data;
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const known = (id: unknown) => { const i = industryById(str(id, 60)); return i && i.sector !== "realty" && i.id !== "other" ? i.id : ""; };
    const industryId = known(data.industryId) || (words.length === 1 && !Array.isArray(data.alternatives) ? words[0] : "");
    const choices = [...new Set([...(Array.isArray(data.alternatives) ? data.alternatives.map(known) : []), ...words])].filter((id) => id && id !== industryId).slice(0, 3);
    const budget = Number(data.maxBudgetInr);
    return {
      realEstate: data.realEstate === true,
      industryId: industryId || null, choices,
      need: str(data.need, 160) || typed.slice(0, 160),
      speciality: str(data.speciality, 80), area: str(data.area, 160), city: str(data.city, 120),
      timeline: str(data.timeline, 32), maxBudgetInr: budget > 0 ? Math.round(budget) : null,
    };
  }

  fieldsFor(sector: Sector) {
    return requirementFieldsFor(sector);
  }

  async create(userId: string, input: CreateInput) {
    const industry = input.industryId ? industryById(input.industryId) : null;
    if (input.industryId && (!industry || industry.sector === "realty")) throw new BadRequestException("Pick a type of business from the list.");
    const sector = industry?.sector ?? input.sector;
    if (!sector || !INDUSTRIES.some((i) => i.sector === sector)) throw new BadRequestException("Pick a type of business from the list.");
    const { fieldGroup } = requirementFieldsFor(sector);
    const fields = { ...(input.need?.trim() ? { [NEED_KEY[fieldGroup]]: input.need.trim().slice(0, 160) } : {}), ...(input.fields ?? {}) };
    const clean = validateRequirementFields(fieldGroup, fields);
    if (input.minBudgetInr !== undefined && input.maxBudgetInr !== undefined && input.minBudgetInr > input.maxBudgetInr) {
      throw new BadRequestException("The minimum budget is higher than the maximum.");
    }

    const [row] = await this.db.insert(businessRequirements).values({
      id: newId(), userId, sector, fieldGroup, fields: clean as never,
      industryId: industry?.id ?? null,
      speciality: input.speciality?.trim().slice(0, 80) || null,
      area: input.area?.trim().slice(0, 160) || null,
      lat: input.lat ?? null, lng: input.lng ?? null,
      private: PRIVATE_SECTORS.includes(sector),
      city: input.city?.trim().slice(0, 120) || null,
      minBudgetInr: input.minBudgetInr && input.minBudgetInr > 0 ? Math.round(input.minBudgetInr) : null,
      maxBudgetInr: input.maxBudgetInr && input.maxBudgetInr > 0 ? Math.round(input.maxBudgetInr) : null,
      timeline: input.timeline?.slice(0, 32) || null,
      note: input.note?.trim().slice(0, 1000) || null,
    }).returning();

    // Health and finance needs never go on the wall.
    if (!row.private) await postActivity(this.db, { authorId: userId, kind: "business_requirement", refId: row.id, body: businessRequirementActivityText(row) });
    const told = await this.tellBusinesses(row).catch(() => ({ count: 0, reach: null }));
    return { ...row, notified: told.count, reach: told.reach };
  }

  private async candidates(industryIds: string[], exceptOwner: string): Promise<Candidate[]> {
    const rows = await this.read.select({
      ownerId: businesses.ownerId, city: businesses.city, locations: businesses.locations,
      name: businesses.name, description: businesses.description, products: businesses.products,
    }).from(businesses)
      .where(and(inArray(businesses.industryId, industryIds), eq(businesses.status, "active")))
      .orderBy(desc(businesses.createdAt)).limit(2000);
    return rows.filter((r) => r.ownerId !== exceptOwner).map((r) => ({
      ownerId: r.ownerId, city: r.city, locations: r.locations ?? [], text: `${r.name} ${r.description ?? ""} ${r.products ?? ""}`,
    }));
  }

  private alert(row: typeof businessRequirements.$inferSelect, ownerIds: string[]) {
    return this.notifs.createMany(ownerIds.map((userId) => ({
      userId, kind: "lead" as const, title: "A buyer near you is looking for what you sell",
      body: [requirementSummaryFor(row), row.area || row.city].filter(Boolean).join(" · "), targetType: "business_requirement", targetId: row.id,
    })));
  }

  /** Businesses of the needed type near the poster (the whole sector when no type is given). */
  private async tellBusinesses(row: typeof businessRequirements.$inferSelect) {
    const industryIds = row.industryId ? [row.industryId] : INDUSTRIES.filter((i) => i.sector === row.sector).map((i) => i.id);
    const { ownerIds, reach } = pickBusinesses(row, await this.candidates(industryIds, row.userId));
    if (ownerIds.length) {
      await this.db.update(businessRequirements).set({ notifiedUserIds: ownerIds }).where(eq(businessRequirements.id, row.id));
      await this.alert(row, ownerIds);
    }
    return { count: ownerIds.length, reach };
  }

  /** A new or newly located business: tell it, and the poster, about needs nobody could be found for. */
  async onBusinessSaved(businessId: string) {
    const [b] = await this.db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!b || b.status !== "active") return;
    const waiting = await this.db.select().from(businessRequirements).where(and(
      eq(businessRequirements.status, "active"), eq(businessRequirements.industryId, b.industryId),
      sql`jsonb_array_length(${businessRequirements.notifiedUserIds}) = 0`, sql`${businessRequirements.userId} <> ${b.ownerId}`,
    )).limit(50);
    const me: Candidate = { ownerId: b.ownerId, city: b.city, locations: b.locations ?? [], text: `${b.name} ${b.description ?? ""} ${b.products ?? ""}` };
    for (const row of waiting) {
      if (!pickBusinesses(row, [me]).ownerIds.length) continue;
      await this.db.update(businessRequirements).set({ notifiedUserIds: [b.ownerId] }).where(eq(businessRequirements.id, row.id));
      await this.alert(row, [b.ownerId]);
      await this.notifs.create({ userId: row.userId, kind: "match", title: "A business for your requirement has joined", body: `${b.name} · ${requirementSummaryFor(row)}`, targetType: "business_requirement", targetId: row.id });
    }
  }

  private async visible(userId: string, id: string) {
    const [row] = await this.read.select().from(businessRequirements).where(eq(businessRequirements.id, id)).limit(1);
    if (!row || (row.userId !== userId && (row.status !== "active" || (row.private && !row.notifiedUserIds.includes(userId))))) {
      throw new NotFoundException("That requirement could not be found.");
    }
    return row;
  }

  /** One requirement: for its poster, the businesses told, and everyone if it is public. */
  async get(userId: string, id: string) {
    const row = await this.visible(userId, id);
    const { notifiedUserIds, lat, lng, ...shown } = row;
    const mine = row.userId === userId;
    return { ...shown, summary: requirementSummaryFor(row), mine, notified: mine ? notifiedUserIds.length : undefined };
  }

  /** "I can help": a chat from the business to the poster, who decides what to share. */
  async respond(userId: string, id: string, note: string) {
    const row = await this.visible(userId, id);
    if (row.userId === userId) throw new BadRequestException("This is your own requirement.");
    if (row.status !== "active") throw new BadRequestException("That requirement is no longer open.");
    const [mine] = await this.read.select({ name: businesses.name, id: businesses.id }).from(businesses)
      .where(and(eq(businesses.ownerId, userId), eq(businesses.status, "active"), ...(row.industryId ? [eq(businesses.industryId, row.industryId)] : []))).limit(1);
    if (!mine) throw new BadRequestException("Only a business of the type they need can reply.");
    const convo = await this.messaging.openWith(userId, row.userId);
    await this.messaging.send(userId, convo.id, { body: [
      `Hi! This is ${mine.name}, about your requirement: ${requirementSummaryFor(row)}.`,
      note.trim().slice(0, 500), `Our page: /business/${mine.id}`,
    ].filter(Boolean).join("\n") });
    await this.notifs.create({ userId: row.userId, kind: "match", title: `${mine.name} can help with your requirement`, body: requirementSummaryFor(row), actorId: userId, targetType: "conversation", targetId: convo.id }).catch(() => null);
    return { conversationId: convo.id };
  }

  async publicList(input: PublicListInput) {
    const limit = Math.min(Math.max(input.limit ?? 24, 1), 50);
    const cursor = decodeCursor(input.cursor);
    const conditions = [eq(businessRequirements.status, "active"), eq(businessRequirements.private, false)];
    if (input.sector) conditions.push(eq(businessRequirements.sector, input.sector));
    if (input.city?.trim()) {
      // "Gurgaon" also finds "Gurugram", and the other renamed cities.
      const names = [...new Set([input.city.trim().toLowerCase(), cityKey(input.city)])];
      conditions.push(or(...names.map((n) => sql`lower(${businessRequirements.city}) = ${n}`))!);
    }
    if (cursor) conditions.push(or(lt(businessRequirements.createdAt, new Date(cursor.t)), and(eq(businessRequirements.createdAt, new Date(cursor.t)), lt(businessRequirements.id, cursor.id)))!);

    const rows = await this.read.select().from(businessRequirements).where(and(...conditions))
      .orderBy(desc(businessRequirements.createdAt), desc(businessRequirements.id)).limit(limit + 1);
    const page = rows.slice(0, limit);
    // Exact pins and who was told stay with us.
    const items = page.map(({ notifiedUserIds: _n, lat: _a, lng: _o, ...r }) => ({ ...r, summary: requirementSummaryFor(r) }));
    const last = rows[limit - 1];
    return { items, nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null };
  }

  async mine(userId: string) {
    const rows = await this.read.select().from(businessRequirements).where(eq(businessRequirements.userId, userId)).orderBy(desc(businessRequirements.createdAt));
    return { items: rows.map(({ notifiedUserIds, lat: _a, lng: _o, ...r }) => ({ ...r, notified: (notifiedUserIds ?? []).length, summary: requirementSummaryFor(r) })) };
  }

  /** Open requirements this member's business was told about, private ones included. */
  async forMe(userId: string) {
    const rows = await this.read.select().from(businessRequirements)
      .where(and(eq(businessRequirements.status, "active"), sql`${businessRequirements.notifiedUserIds} @> ${JSON.stringify([userId])}::jsonb`))
      .orderBy(desc(businessRequirements.createdAt)).limit(30);
    return { items: rows.map(({ notifiedUserIds: _n, lat: _a, lng: _o, ...r }) => ({ ...r, summary: requirementSummaryFor(r) })) };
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
