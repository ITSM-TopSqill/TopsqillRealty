"use client";

import { useEffect } from "react";
import { clientApi } from "@/lib/api";

/** Counts this opening of a business listing's page (the owner's own visits don't count). */
export function BusinessListingViewPing({ id }: { id: string }) {
  useEffect(() => { clientApi(`/v1/business/public-listings/${id}/view`, { method: "POST" }).catch(() => {}); }, [id]);
  return null;
}
