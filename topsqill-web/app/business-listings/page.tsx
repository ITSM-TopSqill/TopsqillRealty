import Link from "next/link";
import { api } from "@/lib/api";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { BusinessListingCard } from "@/components/BusinessListingCard";
import { MoreBusinessListings } from "@/components/MoreBusinessListings";
import type { PublicBusinessListing, Paged } from "@/lib/types";

export const metadata = {
  title: "Business listings",
  description: "Products, courses, services and more from businesses on Topsqill.ai.",
};

const SECTORS: { id: string; label: string }[] = [
  { id: "ecommerce", label: "E-commerce & Retail" },
  { id: "education", label: "Education & Training" },
  { id: "healthcare", label: "Healthcare & Wellness" },
  { id: "finance", label: "Financial Services" },
  { id: "automotive", label: "Automotive & Transportation" },
  { id: "hospitality", label: "Hospitality, Food & Travel" },
  { id: "technology", label: "Technology & Digital Services" },
  { id: "b2b", label: "B2B & Professional Services" },
  { id: "entertainment", label: "Entertainment & Lifestyle" },
  { id: "home_services", label: "Home & Local Services" },
  { id: "property", label: "Property & Infrastructure" },
  { id: "other", label: "Other" },
];

/** Public, cross-account browsing of every business's listings - no sign-in needed, same spirit as real estate's public /listings search. */
export default async function BusinessListingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await getUser();

  const query = new URLSearchParams({ limit: "24" });
  if (sp.sector) query.set("sector", sp.sector);
  if (sp.q) query.set("q", sp.q);

  const results = await api<Paged<PublicBusinessListing>>(`/v1/business/public-listings?${query}`, { revalidate: 30 })
    .catch(() => ({ items: [], nextCursor: null }));
  const clientQuery = new URLSearchParams(query);

  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(sp as Record<string, string>);
    for (const [k, v] of Object.entries(patch)) v === undefined ? next.delete(k) : next.set(k, v);
    return `/business-listings?${next}`;
  };

  return (
    <Shell user={user} current="/business-listings">
      <div className="g2">
        <aside className="left sticky card pad col">
          <div>
            <h4 className="small" style={{ margin: "4px 0 8px" }}>Sector</h4>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              <Link href={link({ sector: undefined })} className={`chip ${!sp.sector ? "on" : ""}`}>All</Link>
              {SECTORS.map((s) => <Link key={s.id} href={link({ sector: s.id })} className={`chip ${sp.sector === s.id ? "on" : ""}`}>{s.label}</Link>)}
            </div>
          </div>
        </aside>

        <section>
          <div className="spread" style={{ marginBottom: 14 }}>
            <div>
              <h1 style={{ fontSize: 24 }}>Business listings</h1>
              <p className="muted small">{results.items.length}{results.nextCursor ? "+" : ""} results</p>
            </div>
            {user ? <Link href="/business" className="btn btn-ai">Manage my businesses</Link> : null}
          </div>

          {results.items.length ? (
            <div className="lgrid">
              {results.items.map((l) => <BusinessListingCard key={l.id} listing={l} />)}
              <MoreBusinessListings key={clientQuery.toString()} cursor={results.nextCursor} query={clientQuery.toString()} />
            </div>
          ) : (
            <Empty title="No listings match this filter" text="Try a different sector, or check back once a business has added one."
              action={<Link href="/business-listings" className="btn btn-o">Clear filters</Link>} />
          )}
        </section>
      </div>
    </Shell>
  );
}
