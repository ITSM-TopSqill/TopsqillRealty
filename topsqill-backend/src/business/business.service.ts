import { Injectable, Inject, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, desc, eq, inArray, lt, or } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businesses, media } from "../db/schema";
import { ClaudeService } from "../ai/claude.service";
import { MediaService } from "../media/media.service";
import { newId, encodeCursor, decodeCursor } from "../common/ids";
import { industryById, industriesBySector, recommendationsFor, INDUSTRIES, type Sector } from "./industries";

const MAX_MEDIA = 12;

type PublicBySectorInput = { sector?: Sector; cursor?: string; limit?: number };

type ProfileInput = {
  name: string; industryId: string; businessModel?: string; description?: string; products?: string;
  targetSegments?: string; geographicMarkets?: string; pricingNotes?: string; revenueModel?: string;
  acquisitionGoals?: string; salesCycle?: string; marketingBudgetInr?: number; existingChannels?: string[];
  mediaIds?: string[]; city?: string; address?: string; website?: string; registrationNo?: string;
  foundedYear?: number; socialLinks?: string[];
};

type DraftProfile = ProfileInput & { industryGuess: { id: string; label: string; confidence: "low" | "medium" | "high" } };

/**
 * Universal Multi-Industry Support, Section 3: the AI Business Discovery
 * Engine. A member describes their (non-real-estate) business in plain
 * language; Claude maps it to real industry fields the member reviews and
 * edits before anything is saved - it never silently writes a profile from
 * free text. Without an AI key, the member just fills the form directly.
 */
@Injectable()
export class BusinessService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DB_READ) private readonly read: Database,
    private readonly claude: ClaudeService,
    private readonly mediaSvc: MediaService,
  ) {}

  industries() { return industriesBySector(); }

  /** Only photos/videos/documents this user actually owns, and never a private file - same rule every listing uses. */
  private async ownMedia(userId: string, requested: string[]) {
    if (!requested.length) return [];
    const owned = await this.read.select({ id: media.id, ownerId: media.ownerId, groupName: media.groupName }).from(media).where(inArray(media.id, requested));
    const allowed = new Set(owned.filter((m) => m.ownerId === userId && m.groupName !== "private").map((m) => m.id));
    return [...new Set(requested.filter((m) => allowed.has(m)))].slice(0, MAX_MEDIA);
  }

  /** The full gallery, in the order the owner set - the first image/video is the cover. */
  private async mediaFor(mediaIds: string[]) {
    if (!mediaIds.length) return [];
    const rows = await this.read.select().from(media).where(inArray(media.id, mediaIds));
    const byId = new Map(rows.map((m) => [m.id, this.mediaSvc.publicView(m)]));
    return mediaIds.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m);
  }

  /** Turns a free-text business description into a reviewable draft profile. Never saved on its own. */
  async draftFromDescription(userId: string, description: string): Promise<DraftProfile> {
    const text = description.trim();
    if (!text) throw new BadRequestException("Describe the business in a sentence or two.");
    const fallback = (): DraftProfile => ({
      name: text.slice(0, 60), industryId: "other",
      description: text, industryGuess: { id: "other", label: "Other / not listed", confidence: "low" },
    });
    if (!(await this.claude.enabledFor("business-discovery"))) return fallback();

    const list = INDUSTRIES.map((i) => `${i.id}: ${i.label}`).join("\n");
    const { data } = await this.claude.json<Partial<DraftProfile> & { industryConfidence?: string }>(
      `A business owner wrote this about their own business:\n"""${text.slice(0, 1500)}"""\n\n` +
      `Pick the single closest industry id from this list (use "other" if none fit well):\n${list}\n\n` +
      `Reply with JSON only: {"name": "short business name", "industryId": "<id from the list>", "industryConfidence": "low"|"medium"|"high", "businessModel": "", "products": "", "targetSegments": "", "geographicMarkets": "", "acquisitionGoals": ""}. ` +
      `Every field except name and industryId/industryConfidence may be left as "" if the text doesn't say. Never invent facts the text doesn't contain.`,
      fallback, { userId, feature: "business-discovery", effort: "low", maxTokens: 500 },
    );
    const industry = industryById(data.industryId ?? "") ?? industryById("other")!;
    const confidence = data.industryConfidence === "high" || data.industryConfidence === "medium" ? data.industryConfidence : "low";
    return {
      name: (data.name || text.slice(0, 60)).slice(0, 160), industryId: industry.id,
      businessModel: data.businessModel || undefined, description: text,
      products: data.products || undefined, targetSegments: data.targetSegments || undefined,
      geographicMarkets: data.geographicMarkets || undefined, acquisitionGoals: data.acquisitionGoals || undefined,
      industryGuess: { id: industry.id, label: industry.label, confidence },
    };
  }

  async create(userId: string, input: ProfileInput) {
    if (!input.name?.trim()) throw new BadRequestException("A business name is needed.");
    if (!industryById(input.industryId)) throw new BadRequestException("Pick an industry from the list.");
    const mediaIds = await this.ownMedia(userId, input.mediaIds ?? []);
    const [row] = await this.db.insert(businesses).values({
      id: newId(), ownerId: userId, name: input.name.trim().slice(0, 160), industryId: input.industryId,
      businessModel: input.businessModel?.slice(0, 120) || null, mediaIds, description: input.description?.slice(0, 2000) || null,
      products: input.products?.slice(0, 2000) || null, targetSegments: input.targetSegments?.slice(0, 1000) || null,
      geographicMarkets: input.geographicMarkets?.slice(0, 500) || null, pricingNotes: input.pricingNotes?.slice(0, 1000) || null,
      city: input.city?.slice(0, 120) || null, address: input.address?.slice(0, 300) || null,
      revenueModel: input.revenueModel?.slice(0, 120) || null, acquisitionGoals: input.acquisitionGoals?.slice(0, 1000) || null,
      salesCycle: input.salesCycle?.slice(0, 60) || null,
      marketingBudgetInr: input.marketingBudgetInr && input.marketingBudgetInr > 0 ? Math.round(input.marketingBudgetInr) : null,
      existingChannels: (input.existingChannels ?? []).slice(0, 10),
      website: input.website?.slice(0, 300) || null, registrationNo: input.registrationNo?.slice(0, 80) || null,
      foundedYear: input.foundedYear && input.foundedYear > 1800 && input.foundedYear <= new Date().getFullYear() ? Math.round(input.foundedYear) : null,
      socialLinks: (input.socialLinks ?? []).filter((s) => s.trim()).slice(0, 10).map((s) => s.trim().slice(0, 300)),
    }).returning();
    const fullMedia = await this.mediaFor(row.mediaIds);
    return { ...row, media: fullMedia, cover: fullMedia[0] ?? null, recommendations: recommendationsFor(row.industryId) };
  }

  async list(userId: string) {
    const rows = await this.read.select().from(businesses).where(eq(businesses.ownerId, userId)).orderBy(desc(businesses.createdAt));
    const covers = await Promise.all(rows.map((r) => this.mediaFor(r.mediaIds.slice(0, 1))));
    return { items: rows.map((r, i) => ({ ...r, cover: covers[i][0] ?? null, recommendations: recommendationsFor(r.industryId) })) };
  }

  /**
   * Browse by business rather than by individual listing: every business in
   * a sector (or, with no sector, this would be every business - callers
   * always pass one), newest first. The business-identity analogue of
   * BusinessListingsService.publicList().
   */
  async publicBySector(input: PublicBySectorInput) {
    const limit = Math.min(Math.max(input.limit ?? 24, 1), 50);
    const cursor = decodeCursor(input.cursor);
    const conditions = [];
    if (input.sector) {
      const ids = INDUSTRIES.filter((i) => i.sector === input.sector).map((i) => i.id);
      conditions.push(inArray(businesses.industryId, ids));
    }
    if (cursor) conditions.push(or(lt(businesses.createdAt, new Date(cursor.t)), and(eq(businesses.createdAt, new Date(cursor.t)), lt(businesses.id, cursor.id)))!);

    const rows = await this.read.select().from(businesses).where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(businesses.createdAt), desc(businesses.id)).limit(limit + 1);
    const page = rows.slice(0, limit);
    const covers = await Promise.all(page.map((r) => this.mediaFor(r.mediaIds.slice(0, 1))));
    const items = page.map((r, i) => ({ id: r.id, name: r.name, industryId: r.industryId, industryLabel: recommendationsFor(r.industryId).industry.label, cover: covers[i][0] ?? null }));
    const last = rows[limit - 1];
    return { items, nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null };
  }

  /**
   * Public, like a real-estate listing page: anyone can view a business's own
   * page (name, gallery, description, products, markets, location, trust
   * signals) - `userId` is only used to decide `isOwner`, which the frontend
   * uses to show the owner-only management tools (listings, marketing plans)
   * or not.
   */
  async get(id: string, userId?: string) {
    const [row] = await this.read.select().from(businesses).where(eq(businesses.id, id)).limit(1);
    if (!row) throw new NotFoundException("That business profile could not be found.");
    const fullMedia = await this.mediaFor(row.mediaIds);
    return { ...row, media: fullMedia, cover: fullMedia[0] ?? null, isOwner: !!userId && row.ownerId === userId, recommendations: recommendationsFor(row.industryId) };
  }
}
