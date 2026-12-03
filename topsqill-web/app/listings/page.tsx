import Link from "next/link";
import { api } from "@/lib/api";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { ListingCard, Empty } from "@/components/ui";
import { MoreListings } from "@/components/MoreListings";
import { BusinessCard } from "@/components/BusinessCard";
import { MoreBusinesses } from "@/components/MoreBusinesses";
import type { Listing, Paged, PublicBusiness } from "@/lib/types";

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

/**
 * Browse every business on Topsqill.ai by industry - real estate included,
 * as one industry among the others (its own "Real Estate" tile, with the
 * same buy/rent/city/BHK/budget browsing it always had). Pick a sector, pick
 * a business in it, then see that business's own page and everything it's
 * listed. Real estate and business listings stay two separate backends
 * (documented throughout src/campaigns and src/business) - this is only a
 * shared, unified way to browse them.
 */
export default async function ListingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await getUser();
  const sectorCategory = SECTORS.find((s) => s.id === sp.sector)?.id ?? null;
  const realtySector = sectorCategory === REALTY_SECTOR;

  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(sp as Record<string, string>);
    for (const [k, v] of Object.entries(patch)) v === undefined ? next.delete(k) : next.set(k, v);
    next.delete("cursor");
    return `/listings?${next}`;
  };

  const realtySectorQuery = new URLSearchParams({ limit: "24" });
  for (const key of ["city", "bhk", "maxPrice"]) if (sp[key]) realtySectorQuery.set(key, sp[key]!);
  if (sp.cursor && realtySector) realtySectorQuery.set("cursor", sp.cursor);
  realtySectorQuery.set("purpose", sp.purpose ?? "sale");

  const businessesQuery = new URLSearchParams({ limit: "24" });
  if (sectorCategory && !realtySector) businessesQuery.set("sector", sectorCategory);

  const [realtySectorItems, businesses] = await Promise.all([
    realtySector ? api<Paged<Listing>>(`/v1/listings?${realtySectorQuery}`).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as Listing[], nextCursor: null }),
    sectorCategory && !realtySector ? api<Paged<PublicBusiness>>(`/v1/business/public?${businessesQuery}`).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as PublicBusiness[], nextCursor: null }),
  ]);

  const totalCount = realtySector ? realtySectorItems.items.length : sectorCategory ? businesses.items.length : SECTORS.length;
  const hasMore = realtySector ? !!realtySectorItems.nextCursor : !!businesses.nextCursor;
  const resultsLabel = sectorCategory ? "results" : "industries";

  return (
    <Shell user={user} current="/listings">
      <div className="g2">
        <aside className="left sticky card pad col">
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

          <div>
            <h4 className="small" style={{ margin: "4px 0 8px" }}>Industry</h4>
            <div className="col" style={{ gap: 4 }}>
              <Link href="/listings" className={`chip ${!sectorCategory ? "on" : ""}`} style={{ justifyContent: "flex-start" }}>All sectors</Link>
              {SECTORS.map((s) => (
                <Link key={s.id} href={link({ sector: s.id })} className={`chip ${sectorCategory === s.id ? "on" : ""}`} style={{ justifyContent: "flex-start" }}>{s.label}</Link>
              ))}
            </div>
          </div>
        </aside>

        <section>
          <div className="spread" style={{ marginBottom: 14 }}>
            <div>
              <h1 style={{ fontSize: 24 }}>
                {sectorCategory ? SECTORS.find((s) => s.id === sectorCategory)?.label : "Business - browse by industry"}
              </h1>
              <p className="muted small">{totalCount}{hasMore ? "+" : ""} {resultsLabel}</p>
            </div>
            {user && realtySector ? (
              <><Link href="/projects/new" className="btn btn-o">Import a project</Link> <Link href="/listings/new" className="btn btn-ai">+ Add listing</Link></>
            ) : null}
          </div>

          {!sectorCategory ? (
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
          ) : businesses.items.length ? (
            <div className="lgrid">
              {businesses.items.map((b) => <BusinessCard key={b.id} business={b} />)}
              <MoreBusinesses key={businessesQuery.toString()} cursor={businesses.nextCursor} query={new URLSearchParams(businessesQuery).toString()} />
            </div>
          ) : (
            <Empty title="No businesses here yet" text="Check back once one's been added to this industry, or browse another sector."
              action={<Link href="/listings" className="btn btn-o">All sectors</Link>} />
          )}
        </section>
      </div>
    </Shell>
  );
}
