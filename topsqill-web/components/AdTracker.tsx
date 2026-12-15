"use client";

import { useEffect } from "react";

const KEY = (listingId: string) => `tsq-ad:${listingId}`;
const WEEK = 7 * 86_400_000;

/**
 * A visitor who arrives from one of the listing's ads (the link carries
 * ?ad=<campaign>) is remembered on this device for a week, so if they enquire
 * later the lead is credited to that campaign. Nothing personal is stored.
 */
export function AdTracker({ listingId }: { listingId: string }) {
  useEffect(() => {
    try {
      const qs = new URLSearchParams(window.location.search);
      const ad = qs.get("ad");
      const src = qs.get("utm_source");   // which platform's ad (meta, google, youtube, linkedin)
      if (ad && /^[\w-]{8,40}$/.test(ad)) localStorage.setItem(KEY(listingId), JSON.stringify({ ad, at: Date.now(), ...(src && /^[a-z]{2,12}$/.test(src) ? { src } : {}) }));
    } catch { /* storage blocked: nothing to remember */ }
  }, [listingId]);
  return null;
}

/** The campaign that brought this visitor to the listing, if it was within the last week. */
export function adFor(listingId: string): string | undefined {
  return seen(listingId)?.ad;
}

/** Which platform's ad it was (so the lead counts for that platform). */
export function adSourceFor(listingId: string): string | undefined {
  return seen(listingId)?.src;
}

function seen(listingId: string) {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(listingId)) ?? "null") as { ad: string; at: number; src?: string } | null;
    return v && Date.now() - v.at < WEEK ? v : undefined;
  } catch { return undefined; }
}
