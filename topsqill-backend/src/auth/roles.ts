import { ForbiddenException } from "@nestjs/common";
import type { AuthUser } from "./public.decorator";

/**
 * Buyer vs seller, picked at sign-up. A buyer can become a seller later (Settings → Account), never the other way. The stored `users.type`
 * keeps its finer real-estate values (dealer/builder) - every value except
 * "buyer" is a seller. Admins pass every seller check.
 */
export const SELLER_TYPES = ["seller", "dealer", "builder"] as const;

export function isSeller(user: Pick<AuthUser, "type" | "isAdmin"> | null | undefined): boolean {
  return !!user && (user.isAdmin || (SELLER_TYPES as readonly string[]).includes(user.type));
}

export function assertSeller(user: Pick<AuthUser, "type" | "isAdmin">, action = "do this") {
  if (!isSeller(user)) throw new ForbiddenException(`Only seller accounts can ${action}.`);
}

/** Business sellers must attach jobs/leads to one of their businesses; real estate dealers/builders may leave them in their real estate group. */
export function isRealEstateSeller(user: Pick<AuthUser, "type">): boolean {
  return user.type === "dealer" || user.type === "builder";
}
