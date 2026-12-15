/**
 * Which of a campaign's platforms brought a visitor: the ad link carries utm_source=<platform>; a
 * campaign on one platform needs no link to tell. Anything else (a link edited by hand) counts as unknown.
 */
export function adPlatformOf(src: string | null | undefined, platforms: string[] | null | undefined): string | null {
  const ps = (platforms ?? []).filter(Boolean);
  if (src && ps.includes(src)) return src;
  return ps.length === 1 ? ps[0] : null;
}
