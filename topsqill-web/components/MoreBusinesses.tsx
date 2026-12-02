"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";
import { BusinessCard } from "./BusinessCard";
import type { PublicBusiness, Paged } from "@/lib/types";

/** More businesses below the first page, added to the grid as they're fetched. */
export function MoreBusinesses({ cursor, query }: { cursor: string | null; query: string }) {
  const [items, setItems] = useState<PublicBusiness[]>([]);
  const [next, setNext] = useState(cursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    if (!next) return;
    setBusy(true); setError("");
    try {
      const res = await clientApi<Paged<PublicBusiness>>(`/v1/business/public?${query}&cursor=${encodeURIComponent(next)}`);
      setItems((xs) => {
        const known = new Set(xs.map((x) => x.id));
        return [...xs, ...res.items.filter((b) => !known.has(b.id))];
      });
      setNext(res.nextCursor);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <>
      {items.map((b) => <BusinessCard key={b.id} business={b} />)}
      {next || error ? (
        <div style={{ gridColumn: "1 / -1", textAlign: "center", marginTop: 4 }}>
          {next ? <button className="btn btn-o" onClick={load} disabled={busy}>{busy ? "Loading…" : "Show more businesses"}</button> : null}
          {error ? <p className="error small" role="alert" style={{ marginTop: 8 }}>{error}</p> : null}
        </div>
      ) : null}
    </>
  );
}
