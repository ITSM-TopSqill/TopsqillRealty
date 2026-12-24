import Link from "next/link";
import { addressLine } from "@/lib/address";
import { LocationsList } from "@/components/LocationsList";
import type { BusinessLocation } from "@/components/BusinessLocations";
import { notFound } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty, ListingCard } from "@/components/ui";
import { imageUrl } from "@/lib/format";
import { BusinessListingCard } from "@/components/BusinessListingCard";
import { Gallery } from "@/components/Gallery";
import { PlansAndDocs } from "@/components/PlansAndDocs";
import { SendEnquiry } from "@/components/SendEnquiry";
import type { Media, PublicBusinessListing, Listing, Paged } from "@/lib/types";
import { BrochureView, type BrochureData } from "@/components/BrochureView";

export const dynamic = "force-dynamic";

type Business = {
  id: string; name: string; industryId: string; description: string | null; products: string | null;
  targetSegments: string | null; geographicMarkets: string | null; acquisitionGoals: string | null;
  city: string | null; address: string | null; locations?: BusinessLocation[];
  website: string | null; registrationNo: string | null; foundedYear: number | null; socialLinks: string[];
  media: Media[]; cover: Media | null; isOwner: boolean; status: string; brochure: BrochureData | null;
  recommendations: { industry: { label: string; sector: string }; objectives: string[]; conversionEvents: string[]; dashboardKpis: string[]; sensitive: boolean; complianceNote: string | null };
};

function safeHost(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const business = await api<Business>(`/v1/business/${id}`).catch(() => null);
  if (!business) return { title: "Business" };
  const title = `${business.name} - ${business.recommendations.industry.label}`;
  const description = business.description?.slice(0, 160) || `${business.name} on Topsqill.`;
  const image = imageUrl(business.cover, "large");
  return {
    title, description,
    openGraph: { title, description, images: image ? [image] : [], type: "profile" },
  };
}

export default async function BusinessDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, token] = await Promise.all([getUser(), getToken()]);

  const business = await api<Business>(`/v1/business/${id}`, { token }).catch(() => null);
  if (!business) notFound();

  const mine = business.isOwner;
  // A real estate business lists properties; every other business lists its own products and services.
  const realty = business.recommendations.industry.sector === "realty";
  const [listings, properties] = await Promise.all([
    realty ? Promise.resolve({ items: [] as PublicBusinessListing[] })
      : api<{ items: PublicBusinessListing[] }>(`/v1/business/public-listings?businessId=${id}&limit=24`).catch(() => ({ items: [] as PublicBusinessListing[] })),
    realty ? api<Paged<Listing>>(`/v1/listings?businessId=${id}&limit=24`).catch(() => ({ items: [] as Listing[], nextCursor: null }))
      : Promise.resolve({ items: [] as Listing[], nextCursor: null }),
  ]);

  const r = business.recommendations;
  // A published brochure is the business's landing page: shown first, in place of the plain profile card.
  const landing = business.brochure?.published ? business.brochure : null;
  const location = addressLine(business.address, business.city);
  const trustBadges = [
    business.foundedYear ? `Est. ${business.foundedYear}` : null,
    business.registrationNo ? `Reg. ${business.registrationNo}` : null,
  ].filter(Boolean);

  return (
    <Shell user={user} current="/listings">
      <Link href="/listings" className="small muted">← Business</Link>

      {landing ? (
        <>
          <div className="spread no-print" style={{ margin: "10px 0 12px", gap: 8, flexWrap: "wrap" }}>
            <span className="small muted">{r.industry.label}{location ? ` · ${location}` : ""}</span>
            <div className="bro-tools">
              {mine ? <Link href={`/my-business/${business.id}?tab=brochure`} className="btn btn-o sm">Edit brochure</Link> : null}
              <a href="#enquire" className="btn btn-o sm">✉️ Enquire</a>
              <a href={`/business/${business.id}/brochure?print=1`} target="_blank" rel="noreferrer" className="btn btn-o sm">⬇ Brochure PDF</a>
            </div>
          </div>
          <div style={{ marginBottom: 20 }}>
            <BrochureView b={landing} enquireHref="#enquire"
              biz={{ id: business.id, name: business.name, industryLabel: r.industry.label, city: business.city, address: business.address, website: business.website, foundedYear: business.foundedYear, media: business.media }}
              listings={listings.items.map((l) => ({ id: l.id, name: l.name, summary: l.summary, cover: l.cover }))} />
          </div>
        </>
      ) : (
      <div className="card pad" style={{ marginTop: 10, marginBottom: 20, overflow: "hidden" }}>
        {business.media.length ? (
          <div style={{ margin: "-20px -20px 16px" }}>
            <Gallery media={business.media} title={business.name} />
          </div>
        ) : null}
        <h1 style={{ fontSize: 26, margin: "0 0 4px" }}>{business.name}</h1>
        <p className="muted small" style={{ marginBottom: 4 }}>{r.industry.label}{location ? ` · ${location}` : ""}</p>
        {trustBadges.length || business.website || business.socialLinks.length ? (
          <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: business.description ? 12 : 0 }}>
            {trustBadges.map((b) => <span key={b} className="pill">{b}</span>)}
            {business.website ? <a href={business.website} target="_blank" rel="noopener noreferrer" className="pill">🔗 Website</a> : null}
            {business.socialLinks.map((s) => <a key={s} href={s} target="_blank" rel="noopener noreferrer" className="pill">🔗 {safeHost(s)}</a>)}
          </div>
        ) : null}
        {business.description ? <p style={{ marginTop: 0, maxWidth: "70ch", whiteSpace: "pre-wrap" }}>{business.description}</p> : null}

        <div className="g2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12, marginTop: 16 }}>
          {business.products ? (
            <div><div className="small muted" style={{ fontWeight: 700 }}>What they offer</div><p className="small" style={{ marginTop: 4 }}>{business.products}</p></div>
          ) : null}
          {business.targetSegments ? (
            <div><div className="small muted" style={{ fontWeight: 700 }}>Who they serve</div><p className="small" style={{ marginTop: 4 }}>{business.targetSegments}</p></div>
          ) : null}
          {business.geographicMarkets ? (
            <div><div className="small muted" style={{ fontWeight: 700 }}>Where they sell</div><p className="small" style={{ marginTop: 4 }}>{business.geographicMarkets}</p></div>
          ) : null}
        </div>
      </div>
      )}

      {business.brochure && !landing ? (
        <div className="card pad" style={{ marginBottom: 16, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", background: "linear-gradient(135deg,rgba(106,63,224,.08),rgba(217,102,140,.08))" }}>
          <div style={{ fontSize: 34 }}>📘</div>
          <div style={{ flex: "1 1 260px" }}>
            <div className="small muted" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: ".08em" }}>Brochure{mine && !business.brochure.published ? " · draft, only you see this" : ""}</div>
            <b style={{ fontSize: 18 }}>{business.brochure.headline}</b>
            {business.brochure.tagline ? <p className="small muted" style={{ margin: "2px 0 0" }}>{business.brochure.tagline}</p> : null}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Link href={`/business/${business.id}/brochure`} className="btn btn-ai sm">View brochure</Link>
            <a href={`/business/${business.id}/brochure?print=1`} target="_blank" rel="noreferrer" className="btn btn-o sm">⬇ PDF</a>
          </div>
        </div>
      ) : null}

      <LocationsList locations={business.locations ?? []} />

      <PlansAndDocs media={business.media} title={business.name} />

      {mine ? (
        <div id="enquire" className="card pad spread" style={{ marginBottom: 16, gap: 10, flexWrap: "wrap", borderLeft: "4px solid var(--vio)", scrollMarginTop: 80 }}>
          <span className="small">This is how buyers see your business{business.status === "paused" ? " - it's paused, so they can't right now" : ""}. Visitors get the enquiry form here; the brochure&apos;s buttons bring them to it.</span>
          <Link href={`/my-business/${business.id}`} className="btn btn-ai sm">Manage in My Business →</Link>
        </div>
      ) : (
        <div id="enquire" style={{ marginBottom: 20, scrollMarginTop: 80 }}>
          <SendEnquiry businessId={business.id} businessName={business.name} signedIn={!!user}
            listings={listings.items.map((l) => ({ id: l.id, name: l.name }))} />
        </div>
      )}

      <h2 style={{ fontSize: 20, marginBottom: 14 }}>Listings</h2>

      {properties.items.length ? (
        <div className="lgrid" style={{ marginBottom: 20 }}>
          {properties.items.map((l) => <ListingCard key={l.id} listing={l} />)}
        </div>
      ) : listings.items.length ? (
        <div className="lgrid" style={{ marginBottom: 20 }}>
          {listings.items.map((l) => <BusinessListingCard key={l.id} listing={l} />)}
        </div>
      ) : (
        <Empty title="No listings yet" text={mine ? "Add your first product, service or offering - it'll show up here and in public search." : "This business hasn't published any listings yet."} />
      )}

    </Shell>
  );
}
