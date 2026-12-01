import Link from "next/link";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { ListingCard, Empty } from "@/components/ui";
import { MoreListings } from "@/components/MoreListings";
import { BusinessListingCard } from "@/components/BusinessListingCard";
import { MoreBusinessListings } from "@/components/MoreBusinessListings";
import type { Listing, Paged, PublicBusinessListing } from "@/lib/types";

export const metadata = {
  title: "Listings",
  description: "Property listings, and every business's products, courses and services, on Topsqill.ai.",
};

const CITIES = ["Gurgaon", "Noida", "Greater Noida", "Delhi", "Mumbai", "Pune", "Bengaluru", "Hyderabad"];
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

/**
 * One "Listings" page for both kinds of listing Topsqill.ai has - real estate
 * (its own dedicated flow: BHK/city/budget) and every other business's
 * products/courses/services (sector-filtered). They stay two separate
 * backends and data models (real estate's own reasons are documented
 * throughout src/campaigns and src/business) - this is just one shared
 * entry point and toggle instead of two disconnected pages.
 */
export default async function ListingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [user, token] = await Promise.all([getUser(), getToken()]);
  const type = sp.type === "business" ? "business" : "realty";

  const toggleLink = (t: "realty" | "business") => `/listings${t === "business" ? "?type=business" : ""}`;
  const typeToggle = (
    <div className="row" style={{ background: "var(--chip)", borderRadius: 12, padding: 4, marginBottom: 14, width: "fit-content" }}>
      <Link href={toggleLink("realty")} className="chip" style={{ border: 0, background: type === "realty" ? "var(--card)" : "transparent" }}>Real estate</Link>
      <Link href={toggleLink("business")} className="chip" style={{ border: 0, background: type === "business" ? "var(--card)" : "transparent" }}>Business listings</Link>
    </div>
  );

  if (type === "business") {
    const query = new URLSearchParams({ limit: "24" });
    if (sp.sector) query.set("sector", sp.sector);
    if (sp.q) query.set("q", sp.q);
    const results = await api<Paged<PublicBusinessListing>>(`/v1/business/public-listings?${query}`, { revalidate: 30 })
      .catch(() => ({ items: [], nextCursor: null }));
    const clientQuery = new URLSearchParams(query);

    const link = (patch: Record<string, string | undefined>) => {
      const next = new URLSearchParams(sp as Record<string, string>);
      next.set("type", "business");
      for (const [k, v] of Object.entries(patch)) v === undefined ? next.delete(k) : next.set(k, v);
      return `/listings?${next}`;
    };

    return (
      <Shell user={user} current="/listings">
        {typeToggle}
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
                action={<Link href="/listings?type=business" className="btn btn-o">Clear filters</Link>} />
            )}
          </section>
        </div>
      </Shell>
    );
  }

  const query = new URLSearchParams({ limit: "24" });
  for (const key of ["city", "locality", "purpose", "kind", "bhk", "minPrice", "maxPrice", "possession", "cursor"]) {
    if (sp[key]) query.set(key, sp[key]!);
  }
  if (!sp.purpose) query.set("purpose", "sale");

  const results = await api<Paged<Listing>>(`/v1/listings?${query}`, { revalidate: 30 })
    .catch(() => ({ items: [], nextCursor: null }));
  // Same filters, without the cursor: "Show more" below appends its own page after this one.
  const clientQuery = new URLSearchParams(query);
  clientQuery.delete("cursor");

  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(sp as Record<string, string>);
    for (const [k, v] of Object.entries(patch)) v === undefined ? next.delete(k) : next.set(k, v);
    next.delete("cursor");
    return `/listings?${next}`;
  };
  const purpose = sp.purpose ?? "sale";

  return (
    <Shell user={user} current="/listings">
      {typeToggle}
      <div className="g2">
        <aside className="left sticky card pad col">
          <div className="row" style={{ background: "var(--chip)", borderRadius: 12, padding: 4 }}>
            {(["sale", "rent"] as const).map((p) => (
              <Link key={p} href={link({ purpose: p })} className="chip"
                style={{ flex: 1, justifyContent: "center", border: 0, background: purpose === p ? "var(--card)" : "transparent" }}>
                {p === "sale" ? "Buy" : "Rent"}
              </Link>
            ))}
          </div>

          <div>
            <h4 className="small" style={{ margin: "4px 0 8px" }}>City</h4>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              <Link href={link({ city: undefined })} className={`chip ${!sp.city ? "on" : ""}`}>All</Link>
              {CITIES.map((c) => <Link key={c} href={link({ city: c })} className={`chip ${sp.city === c ? "on" : ""}`}>{c}</Link>)}
            </div>
          </div>

          <div>
            <h4 className="small" style={{ margin: "4px 0 8px" }}>Bedrooms</h4>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              <Link href={link({ bhk: undefined })} className={`chip ${!sp.bhk ? "on" : ""}`}>Any</Link>
              {[1, 2, 3, 4, 5].map((b) => (
                <Link key={b} href={link({ bhk: String(b) })} className={`chip ${sp.bhk === String(b) ? "on" : ""}`}>
                  {b === 5 ? "5+" : `${b} BHK`}
                </Link>
              ))}
            </div>
          </div>

          <div>
            <h4 className="small" style={{ margin: "4px 0 8px" }}>Budget</h4>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              {(purpose === "rent"
                ? [["25000", "Up to ₹25k"], ["50000", "Up to ₹50k"], ["100000", "Up to ₹1 L"]]
                : [["5000000", "Up to ₹50 L"], ["10000000", "Up to ₹1 Cr"], ["20000000", "Up to ₹2 Cr"], ["50000000", "Up to ₹5 Cr"]]
              ).map(([v, label]) => (
                <Link key={v} href={link({ maxPrice: v })} className={`chip ${sp.maxPrice === v ? "on" : ""}`}>{label}</Link>
              ))}
            </div>
          </div>
        </aside>

        <section>
          <div className="spread" style={{ marginBottom: 14 }}>
            <div>
              <h1 style={{ fontSize: 24 }}>
                {purpose === "rent" ? "Homes for rent" : "Properties for sale"}{sp.city ? ` in ${sp.city}` : ""}
              </h1>
              <p className="muted small">{results.items.length}{results.nextCursor ? "+" : ""} results</p>
            </div>
            {user ? <><Link href="/projects/new" className="btn btn-o">Import a project</Link> <Link href="/listings/new" className="btn btn-ai">+ Add listing</Link></> : null}
          </div>

          {results.items.length ? (
            <div className="lgrid">
              {results.items.map((l) => <ListingCard key={l.id} listing={l} />)}
              <MoreListings key={clientQuery.toString()} cursor={results.nextCursor} query={clientQuery.toString()} />
            </div>
          ) : (
            <Empty title="No listings match these filters" text="Try a wider budget, another city, or fewer filters."
              action={<Link href="/listings" className="btn btn-o">Clear filters</Link>} />
          )}
        </section>
      </div>
    </Shell>
  );
}
