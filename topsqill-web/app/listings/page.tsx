import Link from "next/link";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { ListingCard, Empty } from "@/components/ui";
import { MoreListings } from "@/components/MoreListings";
import { BusinessListingCard } from "@/components/BusinessListingCard";
import { MoreBusinessListings } from "@/components/MoreBusinessListings";
import { BusinessCard } from "@/components/BusinessCard";
import { MoreBusinesses } from "@/components/MoreBusinesses";
import { CategorySelect } from "@/components/CategorySelect";
import type { Listing, Paged, PublicBusinessListing, PublicBusiness } from "@/lib/types";

export const metadata = {
  title: "Business",
  description: "Every business on Topsqill.ai - real estate included, as one industry among many - and everything each one offers.",
};

const CITIES = ["Gurgaon", "Noida", "Greater Noida", "Delhi", "Mumbai", "Pune", "Bengaluru", "Hyderabad"];
const REALTY_SECTOR = "realty";
const SECTORS: { id: string; label: string }[] = [
  { id: REALTY_SECTOR, label: "Real Estate" },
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
const CATEGORY_OPTIONS = [
  { value: "all", label: "All" },
  { value: "business", label: "Business" },
];
type UnifiedItem = { key: string; at: number; node: "realty" | "business"; listing?: Listing; bl?: PublicBusinessListing };

/**
 * One "Business" feed for everything Topsqill.ai has. Real estate isn't a
 * separate top-level mode any more - it's one industry among the others, the
 * same way "E-commerce" or "Healthcare" are: pick it in the sector grid and
 * get the same buy/rent/city/BHK/budget browsing real estate always had.
 * "All" stays a flat, newest-first feed mixing every kind of listing; picking
 * "Business" instead drills down by identity - sector, then business (or, for
 * real estate, straight to the property feed), then that business's own page
 * and everything it's listed. Real estate and business listings stay two
 * separate backends (documented throughout src/campaigns and src/business) -
 * this is only a shared, unified way to browse them.
 */
export default async function ListingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [user, token] = await Promise.all([getUser(), getToken()]);
  const category = sp.category ?? "all"; // "all" | "business"
  const sectorCategory = category === "business" ? SECTORS.find((s) => s.id === sp.sector)?.id ?? null : null;
  const realtySector = sectorCategory === REALTY_SECTOR;

  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(sp as Record<string, string>);
    for (const [k, v] of Object.entries(patch)) v === undefined ? next.delete(k) : next.set(k, v);
    next.delete("cursor");
    return `/listings?${next}`;
  };

  const wantsRealtyFeed = category === "all";
  const wantsBusinessFeed = category === "all";

  const realtyFeedQuery = new URLSearchParams({ limit: "12", purpose: "sale" });

  const realtySectorQuery = new URLSearchParams({ limit: "24" });
  for (const key of ["city", "bhk", "maxPrice"]) if (sp[key]) realtySectorQuery.set(key, sp[key]!);
  if (sp.cursor && realtySector) realtySectorQuery.set("cursor", sp.cursor);
  realtySectorQuery.set("purpose", sp.purpose ?? "sale");

  const businessFeedQuery = new URLSearchParams({ limit: "12" });

  const businessesQuery = new URLSearchParams({ limit: "24" });
  if (sectorCategory && !realtySector) businessesQuery.set("sector", sectorCategory);

  const [realtyFeed, businessFeed, realtySectorItems, businesses] = await Promise.all([
    wantsRealtyFeed ? api<Paged<Listing>>(`/v1/listings?${realtyFeedQuery}`, { revalidate: 30 }).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as Listing[], nextCursor: null }),
    wantsBusinessFeed ? api<Paged<PublicBusinessListing>>(`/v1/business/public-listings?${businessFeedQuery}`, { revalidate: 30 }).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as PublicBusinessListing[], nextCursor: null }),
    realtySector ? api<Paged<Listing>>(`/v1/listings?${realtySectorQuery}`, { revalidate: 30 }).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as Listing[], nextCursor: null }),
    sectorCategory && !realtySector ? api<Paged<PublicBusiness>>(`/v1/business/public?${businessesQuery}`, { revalidate: 30 }).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as PublicBusiness[], nextCursor: null }),
  ]);

  const unified: UnifiedItem[] = [
    ...realtyFeed.items.map((l): UnifiedItem => ({ key: `r-${l.id}`, at: l.publishedAt ? new Date(l.publishedAt).getTime() : 0, node: "realty", listing: l })),
    ...businessFeed.items.map((b): UnifiedItem => ({ key: `b-${b.id}`, at: new Date(b.createdAt).getTime(), node: "business", bl: b })),
  ].sort((a, b) => b.at - a.at);

  const totalCount = realtySector ? realtySectorItems.items.length : sectorCategory ? businesses.items.length : category === "business" ? SECTORS.length : unified.length;
  const hasMore = realtySector ? !!realtySectorItems.nextCursor : sectorCategory ? !!businesses.nextCursor : !!realtyFeed.nextCursor || !!businessFeed.nextCursor;
  const resultsLabel = category === "business" && !sectorCategory ? "industries" : "results";

  return (
    <Shell user={user} current="/listings">
      <div className="field mobile-only card pad" style={{ marginBottom: 12 }}>
        <label htmlFor="listings-category-m">Category</label>
        <CategorySelect value={category} options={CATEGORY_OPTIONS} />
      </div>
      <div className="g2">
        <aside className="left sticky card pad col">
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="listings-category">Category</label>
            <CategorySelect value={category} options={CATEGORY_OPTIONS} />
          </div>

          {realtySector ? (
            <>
              <div className="row" style={{ background: "var(--chip)", borderRadius: 12, padding: 4 }}>
                {(["sale", "rent"] as const).map((p) => (
                  <Link key={p} href={link({ purpose: p })} className="chip"
                    style={{ flex: 1, justifyContent: "center", border: 0, background: (sp.purpose ?? "sale") === p ? "var(--card)" : "transparent" }}>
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
                    <Link key={b} href={link({ bhk: String(b) })} className={`chip ${sp.bhk === String(b) ? "on" : ""}`}>{b === 5 ? "5+" : `${b} BHK`}</Link>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="small" style={{ margin: "4px 0 8px" }}>Budget</h4>
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {((sp.purpose ?? "sale") === "rent"
                    ? [["25000", "Up to ₹25k"], ["50000", "Up to ₹50k"], ["100000", "Up to ₹1 L"]]
                    : [["5000000", "Up to ₹50 L"], ["10000000", "Up to ₹1 Cr"], ["20000000", "Up to ₹2 Cr"], ["50000000", "Up to ₹5 Cr"]]
                  ).map(([v, label]) => (
                    <Link key={v} href={link({ maxPrice: v })} className={`chip ${sp.maxPrice === v ? "on" : ""}`}>{label}</Link>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {category === "business" ? (
            <div>
              <h4 className="small" style={{ margin: "4px 0 8px" }}>Industry</h4>
              <div className="col" style={{ gap: 4 }}>
                <Link href={link({ sector: undefined })} className={`chip ${!sectorCategory ? "on" : ""}`} style={{ justifyContent: "flex-start" }}>All sectors</Link>
                {SECTORS.map((s) => (
                  <Link key={s.id} href={link({ sector: s.id })} className={`chip ${sectorCategory === s.id ? "on" : ""}`} style={{ justifyContent: "flex-start" }}>{s.label}</Link>
                ))}
              </div>
            </div>
          ) : null}
        </aside>

        <section>
          <div className="spread" style={{ marginBottom: 14 }}>
            <div>
              <h1 style={{ fontSize: 24 }}>
                {category === "all" ? "Listings"
                  : sectorCategory ? SECTORS.find((s) => s.id === sectorCategory)?.label
                  : "Business - browse by industry"}
              </h1>
              <p className="muted small">{totalCount}{hasMore ? "+" : ""} {resultsLabel}</p>
            </div>
            {user && realtySector ? (
              <><Link href="/projects/new" className="btn btn-o">Import a project</Link> <Link href="/listings/new" className="btn btn-ai">+ Add listing</Link></>
            ) : null}
          </div>

          {category === "business" && !sectorCategory ? (
            <div className="lgrid">
              {SECTORS.map((s) => (
                <Link key={s.id} href={link({ sector: s.id })} className="card pad" style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", minHeight: 96, fontWeight: 700 }}>
                  {s.label}
                </Link>
              ))}
            </div>
          ) : realtySector ? (
            realtySectorItems.items.length ? (
              <div className="lgrid">
                {realtySectorItems.items.map((l) => <ListingCard key={l.id} listing={l} />)}
                <MoreListings key={realtySectorQuery.toString()} cursor={realtySectorItems.nextCursor} query={new URLSearchParams(realtySectorQuery).toString()} />
              </div>
            ) : (
              <Empty title="No properties match this filter" text="Try a different city or budget, or check back once one's been added."
                action={<Link href={link({ city: undefined, bhk: undefined, maxPrice: undefined })} className="btn btn-o">Clear filters</Link>} />
            )
          ) : sectorCategory ? (
            businesses.items.length ? (
              <div className="lgrid">
                {businesses.items.map((b) => <BusinessCard key={b.id} business={b} />)}
                <MoreBusinesses key={businessesQuery.toString()} cursor={businesses.nextCursor} query={new URLSearchParams(businessesQuery).toString()} />
              </div>
            ) : (
              <Empty title="No businesses here yet" text="Check back once one's been added to this industry, or browse another sector."
                action={<Link href={link({ sector: undefined })} className="btn btn-o">All sectors</Link>} />
            )
          ) : unified.length ? (
            <div className="lgrid">
              {unified.map((it) => it.node === "realty"
                ? <ListingCard key={it.key} listing={it.listing!} />
                : <BusinessListingCard key={it.key} listing={it.bl!} />)}
              {(realtyFeed.nextCursor || businessFeed.nextCursor) ? (
                <div style={{ gridColumn: "1 / -1", textAlign: "center", marginTop: 4 }} className="row">
                  {realtyFeed.nextCursor ? <Link href={link({ category: "business", sector: REALTY_SECTOR })} className="btn btn-o">See more real estate →</Link> : null}
                  {businessFeed.nextCursor ? <MoreBusinessListings key={businessFeedQuery.toString()} cursor={businessFeed.nextCursor} query={new URLSearchParams(businessFeedQuery).toString()} /> : null}
                </div>
              ) : null}
            </div>
          ) : (
            <Empty title="No listings match this filter" text="Try a different category, or check back once one's been added."
              action={<Link href="/listings" className="btn btn-o">Clear filters</Link>} />
          )}
        </section>
      </div>
    </Shell>
  );
}
