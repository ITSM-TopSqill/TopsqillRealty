import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty, ListingCard } from "@/components/ui";
import { BusinessListingCard } from "@/components/BusinessListingCard";
import type { PublicBusinessListing, Listing, Paged } from "@/lib/types";

export const dynamic = "force-dynamic";

type Business = { name: string; isOwner: boolean; recommendations: { industry: { sector: string } } };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const business = await api<Business>(`/v1/business/${id}`).catch(() => null);
  return { title: business ? `Listings from ${business.name}` : "Listings" };
}

/** All of one business's listings, a page at a time. */
export default async function BusinessListingsPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ cursor?: string }>;
}) {
  const [{ id }, { cursor }] = await Promise.all([params, searchParams]);
  const [user, token] = await Promise.all([getUser(), getToken()]);
  const business = await api<Business>(`/v1/business/${id}`, { token }).catch(() => null);
  if (!business) notFound();

  // A real estate business lists properties; every other business lists its own products and services.
  const realty = business.recommendations.industry.sector === "realty";
  const query = `?businessId=${id}&limit=48${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  const res = await api<Paged<Listing | PublicBusinessListing>>(`${realty ? "/v1/listings" : "/v1/business/public-listings"}${query}`)
    .catch(() => ({ items: [], nextCursor: null }));

  return (
    <Shell user={user} current="/listings">
      <Link href={`/business/${id}`} className="small muted">← {business.name}</Link>
      <h1 style={{ fontSize: 24, margin: "8px 0 16px" }}>Listings from {business.name}</h1>

      {res.items.length ? (
        <div className="lgrid" style={{ marginBottom: 20 }}>
          {realty
            ? (res.items as Listing[]).map((l) => <ListingCard key={l.id} listing={l} />)
            : (res.items as PublicBusinessListing[]).map((l) => <BusinessListingCard key={l.id} listing={l} />)}
        </div>
      ) : (
        <Empty title="No listings yet" text={business.isOwner ? "Add your first product, service or offering - it'll show up here and in public search." : "This business hasn't published any listings yet."} />
      )}

      <div className="row" style={{ gap: 8 }}>
        {cursor ? <Link href={`/business/${id}/listings`} className="btn btn-o sm">← First page</Link> : null}
        {res.nextCursor ? <Link href={`/business/${id}/listings?cursor=${encodeURIComponent(res.nextCursor)}`} className="btn btn-o sm">More listings →</Link> : null}
      </div>
    </Shell>
  );
}
