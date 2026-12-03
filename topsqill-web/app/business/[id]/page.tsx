import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { imageUrl } from "@/lib/format";
import { BusinessListingsPanel } from "@/components/BusinessListingsPanel";
import { BusinessListingCard } from "@/components/BusinessListingCard";
import { Gallery } from "@/components/Gallery";
import { PlansAndDocs } from "@/components/PlansAndDocs";
import { SendEnquiry } from "@/components/SendEnquiry";
import type { Media, PublicBusinessListing } from "@/lib/types";

export const dynamic = "force-dynamic";

type Business = {
  id: string; name: string; industryId: string; description: string | null; products: string | null;
  targetSegments: string | null; geographicMarkets: string | null; acquisitionGoals: string | null;
  city: string | null; address: string | null;
  website: string | null; registrationNo: string | null; foundedYear: number | null; socialLinks: string[];
  media: Media[]; cover: Media | null; isOwner: boolean; status: string;
  recommendations: { industry: { label: string }; objectives: string[]; conversionEvents: string[]; dashboardKpis: string[]; sensitive: boolean; complianceNote: string | null };
};
type GenericCampaign = { id: string; name: string; objective: string; conversionEvent: string; budgetInr: number; days: number; status: string };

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
  const [listings, campaigns] = await Promise.all([
    api<{ items: PublicBusinessListing[] }>(`/v1/business/public-listings?businessId=${id}&limit=24`).catch(() => ({ items: [] as PublicBusinessListing[] })),
    mine ? api<{ items: GenericCampaign[] }>(`/v1/business/${id}/campaigns`, { token }).catch(() => ({ items: [] as GenericCampaign[] })) : Promise.resolve({ items: [] as GenericCampaign[] }),
  ]);

  const r = business.recommendations;
  const location = [business.address, business.city].filter(Boolean).join(", ");
  const trustBadges = [
    business.foundedYear ? `Est. ${business.foundedYear}` : null,
    business.registrationNo ? `Reg. ${business.registrationNo}` : null,
  ].filter(Boolean);

  return (
    <Shell user={user} current="/listings">
      <Link href="/listings" className="small muted">← Business</Link>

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

      <PlansAndDocs media={business.media} title={business.name} />

      {mine ? (
        <div className="card pad spread" style={{ marginBottom: 16, gap: 10, flexWrap: "wrap", borderLeft: "4px solid var(--vio)" }}>
          <span className="small">This is how buyers see your business{business.status === "paused" ? " - it's paused, so they can't right now" : ""}.</span>
          <Link href={`/my-business/${business.id}`} className="btn btn-ai sm">Manage in My Business →</Link>
        </div>
      ) : (
        <div style={{ marginBottom: 20 }}>
          <SendEnquiry businessId={business.id} businessName={business.name} signedIn={!!user}
            listings={listings.items.map((l) => ({ id: l.id, name: l.name }))} />
        </div>
      )}

      <h2 style={{ fontSize: 20, marginBottom: 14 }}>Listings</h2>

      {listings.items.length ? (
        <div className="lgrid" style={{ marginBottom: 20 }}>
          {listings.items.map((l) => <BusinessListingCard key={l.id} listing={l} />)}
        </div>
      ) : (
        <Empty title="No listings yet" text={mine ? "Add your first product, service or offering - it'll show up here and in public search." : "This business hasn't published any listings yet."} />
      )}

      {mine ? (
        <>
          {r.sensitive ? (
            <div className="card pad" style={{ marginBottom: 16, borderLeft: "4px solid var(--amber,#E08A00)" }}>
              <b>⚠️ Extra ad-policy restrictions apply</b>
              <p className="small" style={{ marginTop: 4 }}>{r.complianceNote}</p>
            </div>
          ) : null}

          <div className="g2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12, marginBottom: 20 }}>
            <div className="card pad">
              <div className="small muted" style={{ fontWeight: 700 }}>Recommended objectives</div>
              <p className="small" style={{ marginTop: 4 }}>{r.objectives.join(", ")}</p>
            </div>
            <div className="card pad">
              <div className="small muted" style={{ fontWeight: 700 }}>Conversion events to track</div>
              <p className="small" style={{ marginTop: 4 }}>{r.conversionEvents.join(", ")}</p>
            </div>
            <div className="card pad">
              <div className="small muted" style={{ fontWeight: 700 }}>This industry's dashboard looks at</div>
              <p className="small" style={{ marginTop: 4 }}>{r.dashboardKpis.join(", ")}</p>
            </div>
          </div>

          <h2 style={{ fontSize: 20, marginBottom: 10 }}>Manage listings</h2>
          <BusinessListingsPanel businessId={business.id} />

          <div className="spread" style={{ marginBottom: 10, marginTop: 20 }}>
            <h2 style={{ fontSize: 20 }}>Marketing plans</h2>
            <Link href={`/business/${business.id}/campaigns/new`} className="btn btn-ai">+ New plan</Link>
          </div>

          {campaigns.items.length ? (
            <div className="col" style={{ gap: 8 }}>
              {campaigns.items.map((c) => (
                <div key={c.id} className="card pad">
                  <b>{c.name}</b> <span className="pill" style={{ marginLeft: 8 }}>{c.status}</span>
                  <div className="small muted" style={{ marginTop: 4 }}>{c.objective} · tracking {c.conversionEvent} · ₹{c.budgetInr.toLocaleString("en-IN")} over {c.days} days</div>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No marketing plans yet" text="Draft an objective, a conversion event to track, and a budget - matched to this business's industry."
              action={<Link href={`/business/${business.id}/campaigns/new`} className="btn btn-ai">Draft a plan</Link>} />
          )}

          <p className="small muted" style={{ marginTop: 20, maxWidth: "70ch" }}>
            These plans are drafts only - Topsqill doesn&apos;t yet launch non-real-estate campaigns to Meta, Google or any other channel. Real-estate ads still launch from the <Link href="/campaigns">Campaigns</Link> page as before.
          </p>
        </>
      ) : null}
    </Shell>
  );
}
