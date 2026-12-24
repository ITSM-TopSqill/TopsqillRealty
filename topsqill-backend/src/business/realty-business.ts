import { BadRequestException } from "@nestjs/common";
import { and, asc, eq, like } from "drizzle-orm";
import type { Database } from "../db/db.module";
import { businesses, users } from "../db/schema";
import { newId } from "../common/ids";
import { isRealtyIndustry } from "./industries";
import { findBusinessType } from "./business-types";

type Db = Pick<Database, "select" | "insert">;

/**
 * Real estate is a business like any other: every property listing, project, real estate
 * campaign and lead belongs to one of the member's real estate businesses.
 *
 * - `businessId` given: it must be the member's own real estate business.
 * - none given: their oldest real estate business; if they have none yet and `create`
 *   is set, one is made for them (named after them, typed by their account kind),
 *   so older flows that never asked for a business keep working.
 */
export async function realtyBusinessFor(db: Db, userId: string, businessId?: string | null, create = true): Promise<string | null> {
  if (businessId) {
    const [b] = await db.select({ id: businesses.id, industryId: businesses.industryId }).from(businesses)
      .where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId))).limit(1);
    if (!b || !isRealtyIndustry(b.industryId)) throw new BadRequestException("Pick one of your own real estate businesses.");
    return b.id;
  }
  const [existing] = await db.select({ id: businesses.id }).from(businesses)
    .where(and(eq(businesses.ownerId, userId), like(businesses.industryId, "real\\_estate\\_%"))).orderBy(asc(businesses.createdAt)).limit(1);
  if (existing) return existing.id;
  if (!create) return null;
  const [u] = await db.select({ name: users.name, type: users.type, city: users.city, sector: users.businessSector, businessType: users.businessType }).from(users).where(eq(users.id, userId)).limit(1);
  const name = !u?.name || u.name === "New member" ? "My Real Estate" : `${u.name} Real Estate`;
  const picked = u?.sector === "realty" ? findBusinessType(u.sector, u.businessType) : null;
  const industryId = picked ? picked.industryId : u?.type === "builder" ? "real_estate_developer" : u?.type === "dealer" ? "real_estate_agency" : "real_estate_owner";
  const [row] = await db.insert(businesses).values({ id: newId(), ownerId: userId, name: name.slice(0, 160), industryId, city: u?.city ?? null })
    .returning({ id: businesses.id });
  return row.id;
}
