import Link from "next/link";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { ListingCard, Empty } from "@/components/ui";
import { MoreListings } from "@/components/MoreListings";
import { BusinessListingCard } from "@/components/BusinessListingCard";
import { MoreBusinessListings } from "@/components/MoreBusinessListings";
import { CategorySelect } from "@/components/CategorySelect";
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
const CATEGORY_OPTIONS = [
  { value: "all", label: "All" },
  { value: "realty", label: "Real estate" },
  { value: "business", label: "All business listings" },
  ...SECTORS.map((s) => ({ value: s.id, label: s.label })),
];
type FieldDef = { key: string; label: string; type: string; options?: string[] };
type SectorFields = { fieldGroup: string; selects: FieldDef[]; priceKey: string | null };
type UnifiedItem = { key: string; at: number; node: "realty" | "business"; listing?: Listing; bl?: PublicBusinessListing };

/**
 * One "Listings" feed for everything Topsqill.ai has - real estate properties
 * and every business's products/courses/services, together, newest first,
 * each shown with a photo and its own most important field up front. No
 * separate "real estate" mode: "Category" is just another filter, the way
 * real estate search already filters by city. Picking a sector also surfaces
 * that sector's own filter chips (e.g. Availability for products, Mode for
 * courses) - the same field schema the listing form itself uses, never a
 * hardcoded filter list. Real estate and business listings stay two separate
 * backends (documented throughout src/campaigns and src/business) - this is
 * only a shared, unified way to browse them.
 */
export default async function ListingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [user, token] = await Promise.all([getUser(), getToken()]);
  const category = sp.category ?? "all"; // "all" | "realty" | "business" | a sector id
  const sectorCategory = SECTORS.some((s) => s.id === category) ? category : null;

  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(sp as Record<string, string>);
    for (const [k, v] of Object.entries(patch)) v === undefined ? next.delete(k) : next.set(k, v);
    next.delete("cursor");
    return `/listings?${next}`;
  };

  const wantsRealty = category === "all" || category === "realty";
  const wantsBusiness = category !== "realty";

  const sectorFields = sectorCategory
    ? await api<SectorFields>(`/v1/business/sector-fields?sector=${sectorCategory}`).catch(() => null)
    : null;

  const realtyQuery = new URLSearchParams({ limit: category === "all" ? "12" : "24" });
  for (const key of ["city", "bhk", "maxPrice"]) if (sp[key]) realtyQuery.set(key, sp[key]!);
  if (sp.cursor && category === "realty") realtyQuery.set("cursor", sp.cursor);
  realtyQuery.set("purpose", sp.purpose ?? "sale");

  const businessQuery = new URLSearchParams({ limit: category === "all" ? "12" : "24" });
  if (sectorCategory) {
    businessQuery.set("sector", sectorCategory);
    if (sp.field) businessQuery.set("field", sp.field);
    if (sp.value) businessQuery.set("value", sp.value);
    if (sp.minPrice) businessQuery.set("minPrice", sp.minPrice);
    if (sp.maxPrice && category !== "realty") businessQuery.set("maxPrice", sp.maxPrice);
  }
  if (sp.cursor && category !== "realty") businessQuery.set("cursor", sp.cursor);

  const [realty, business] = await Promise.all([
    wantsRealty ? api<Paged<Listing>>(`/v1/listings?${realtyQuery}`, { revalidate: 30 }).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as Listing[], nextCursor: null }),
    wantsBusiness ? api<Paged<PublicBusinessListing>>(`/v1/business/public-listings?${businessQuery}`, { revalidate: 30 }).catch(() => ({ items: [], nextCursor: null })) : Promise.resolve({ items: [] as PublicBusinessListing[], nextCursor: null }),
  ]);

  const unified: UnifiedItem[] = [
    ...realty.items.map((l): UnifiedItem => ({ key: `r-${l.id}`, at: l.publishedAt ? new Date(l.publishedAt).getTime() : 0, node: "realty", listing: l })),
    ...business.items.map((b): UnifiedItem => ({ key: `b-${b.id}`, at: new Date(b.createdAt).getTime(), node: "business", bl: b })),
  ].sort((a, b) => b.at - a.at);

  const totalCount = unified.length;
  const hasMore = !!realty.nextCursor || !!business.nextCursor;

  return (
    <Shell user={user} current="/listings">
      <div className="g2">
        <aside className="left sticky card pad col">
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="listings-category">Category</label>
            <CategorySelect value={category} options={CATEGORY_OPTIONS} />
          </div>

          {category === "realty" ? (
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

          {sectorCategory && sectorFields ? (
            <>
              {sectorFields.selects.map((f) => (
                <div key={f.key}>
                  <h4 className="small" style={{ margin: "4px 0 8px" }}>{f.label}</h4>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    <Link href={link({ field: undefined, value: undefined })} className={`chip ${!sp.value || sp.field !== f.key ? "on" : ""}`}>Any</Link>
                    {f.options?.map((o) => (
                      <Link key={o} href={link({ field: f.key, value: o })} className={`chip ${sp.field === f.key && sp.value === o ? "on" : ""}`}>{o.replace(/_/g, " ")}</Link>
                    ))}
                  </div>
                </div>
              ))}
              {sectorFields.priceKey ? (
                <div>
                  <h4 className="small" style={{ margin: "4px 0 8px" }}>Price</h4>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    <Link href={link({ maxPrice: undefined })} className={`chip ${!sp.maxPrice ? "on" : ""}`}>Any</Link>
                    {[["1000", "Up to ₹1k"], ["5000", "Up to ₹5k"], ["25000", "Up to ₹25k"], ["100000", "Up to ₹1 L"]].map(([v, label]) => (
                      <Link key={v} href={link({ maxPrice: v })} className={`chip ${sp.maxPrice === v ? "on" : ""}`}>{label}</Link>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </aside>

        <section>
          <div className="spread" style={{ marginBottom: 14 }}>
            <div>
              <h1 style={{ fontSize: 24 }}>
                {category === "realty" ? "Properties for sale" : category === "all" ? "Listings" : category === "business" ? "Business listings" : SECTORS.find((s) => s.id === category)?.label ?? "Listings"}
              </h1>
              <p className="muted small">{totalCount}{hasMore ? "+" : ""} results</p>
            </div>
            {user ? (
              category === "realty"
                ? <><Link href="/projects/new" className="btn btn-o">Import a project</Link> <Link href="/listings/new" className="btn btn-ai">+ Add listing</Link></>
                : <Link href="/business" className="btn btn-ai">Manage my businesses</Link>
            ) : null}
          </div>

          {unified.length ? (
            <div className="lgrid">
              {unified.map((it) => it.node === "realty"
                ? <ListingCard key={it.key} listing={it.listing!} />
                : <BusinessListingCard key={it.key} listing={it.bl!} />)}
              {category === "realty" ? (
                <MoreListings key={realtyQuery.toString()} cursor={realty.nextCursor} query={new URLSearchParams(realtyQuery).toString()} />
              ) : category !== "all" ? (
                <MoreBusinessListings key={businessQuery.toString()} cursor={business.nextCursor} query={new URLSearchParams(businessQuery).toString()} />
              ) : (realty.nextCursor || business.nextCursor) ? (
                <div style={{ gridColumn: "1 / -1", textAlign: "center", marginTop: 4 }} className="row">
                  {realty.nextCursor ? <Link href={link({ category: "realty" })} className="btn btn-o">See more real estate →</Link> : null}
                  {business.nextCursor ? <Link href={link({ category: "business" })} className="btn btn-o">See more business listings →</Link> : null}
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
