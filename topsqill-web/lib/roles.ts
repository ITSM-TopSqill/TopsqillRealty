/** Mirrors the API's src/auth/roles.ts: every account type except "buyer" is a seller; admins count as sellers. */
export function isSeller(user: { type: string; isAdmin?: boolean } | null | undefined): boolean {
  return !!user && (!!user.isAdmin || user.type !== "buyer");
}

/** Real estate dealers/builders may keep leads and jobs outside any business, in their "Real estate" group. */
export function isRealEstateSeller(user: { type: string } | null | undefined): boolean {
  return user?.type === "dealer" || user?.type === "builder";
}
