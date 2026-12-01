"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";
import { BusinessListingCard } from "./BusinessListingCard";
import type { PublicBusinessListing, Paged } from "@/lib/types";

/** More business listings below the first page, added to the grid as they're fetched. */
export function MoreBusinessListings({ cursor, query }: { cursor: string | null; query: string }) {
  const [items, setItems] = useState<PublicBusinessListing[]>([]);
  const [next, setNext] = useState(cursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    if (!next) return;
    setBusy(true); setError("");
    try {
      const res = await clientApi<Paged<PublicBusinessListing>>(`/v1/business/public-listings?${query}&cursor=${encodeURIComponent(next)}`);
      setItems((xs) => {
        const known = new Set(xs.map((x) => x.id));
        return [...xs, ...res.items.filter((l) => !known.has(l.id))];
      });
      setNext(res.nextCursor);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <>
      {items.map((l) => <BusinessListingCard key={l.id} listing={l} />)}
      {next || error ? (
        <div style={{ gridColumn: "1 / -1", textAlign: "center", marginTop: 4 }}>
          {next ? <button className="btn btn-o" onClick={load} disabled={busy}>{busy ? "Loading…" : "Show more listings"}</button> : null}
          {error ? <p className="error small" role="alert" style={{ marginTop: 8 }}>{error}</p> : null}
        </div>
      ) : null}
    </>
  );
}
