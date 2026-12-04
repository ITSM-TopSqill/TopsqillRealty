import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Gallery } from "@/components/Gallery";
import { SendEnquiry } from "@/components/SendEnquiry";
import { GROUP_LABEL } from "@/components/BusinessListingCard";
import { imageUrl, timeAgo } from "@/lib/format";
import type { Media } from "@/lib/types";

export const dynamic = "force-dynamic";

type Detail = { key: string; label: string; type: string; value: unknown };
type BusinessListing = {
  id: string; name: string; description: string | null; fieldGroup: string; status: string; createdAt: string;
  summary: string; details: Detail[]; media: Media[]; isOwner: boolean;
  business: { id: string; name: string; city: string | null; industryLabel: string | null; status: string; cover: Media | null };
};

/** "₹1,200" for the price fields, "In stock" for a select value, the date for a date, the text as typed otherwise. */
function show(d: Detail): string {
  if (d.type === "number" && /inr$/i.test(d.key)) return `₹${Number(d.value).toLocaleString("en-IN")}`;
  if (d.type === "select") { const s = String(d.value).replace(/_/g, " "); return s[0].toUpperCase() + s.slice(1); }
  if (d.type === "date") return new Date(String(d.value)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return String(d.value);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = await api<BusinessListing>(`/v1/business/public-listings/${id}`).catch(() => null);
  if (!l) return { title: "Listing not found" };
  const title = `${l.name} - ${l.business.name}`;
  const description = (l.description ?? l.summary ?? "").slice(0, 160) || `${l.name} from ${l.business.name} on Topsqill.ai.`;
  const image = imageUrl(l.media[0], "large");
  return { title, description, openGraph: { title, description, images: image ? [image] : [] } };
}

/** One business listing's own page: photos, every detail the seller filled in, the business behind it, and an enquiry. */
export default async function BusinessListingPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user, token] = await Promise.all([params, getUser(), getToken()]);
  const listing = await api<BusinessListing>(`/v1/business/public-listings/${id}`, { token }).catch(() => null);
  if (!listing) notFound();
  const price = listing.details.find((d) => d.type === "number" && /inr$/i.test(d.key) && !/compare/i.test(d.key));
  const rest = listing.details.filter((d) => d !== price);
  const b = listing.business;
  const bizCover = imageUrl(b.cover, "thumb");

  return (
    <Shell user={user} current="/listings">
      <Link href={`/business/${b.id}`} className="small muted">← {b.name}</Link>

      {listing.isOwner && (listing.status !== "active" || b.status !== "active") ? (
        <div className="card pad" role="status" style={{ margin: "10px 0", borderLeft: "4px solid #E08A00" }}>
          <b>Only you can see this.</b> <span className="small muted">
            {b.status !== "active" ? "The business is paused." : "This listing is unpublished."} Publish it from My Business to show it to buyers.
          </span>
        </div>
      ) : null}

      <div className="g2" style={{ gridTemplateColumns: "minmax(0,1fr) 320px", gap: 16, marginTop: 10, alignItems: "start" }}>
        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          <div className="card" style={{ overflow: "hidden" }}>
            {listing.media.length ? <Gallery media={listing.media} title={listing.name} /> : null}
            <div className="pad">
              <span className="pill" style={{ marginBottom: 8 }}>{GROUP_LABEL[listing.fieldGroup] ?? listing.fieldGroup}</span>
              <h1 style={{ fontSize: 26, margin: "8px 0 4px" }}>{listing.name}</h1>
              {price ? <div style={{ font: '800 26px/1.2 "Bricolage Grotesque", system-ui, sans-serif' }}>{show(price)}</div> : null}
              <p className="small muted" style={{ marginTop: 4 }}>From <Link href={`/business/${b.id}`} style={{ fontWeight: 700 }}>{b.name}</Link>{b.city ? ` · ${b.city}` : ""} · listed {timeAgo(listing.createdAt)}</p>
            </div>
          </div>

          {rest.length ? (
            <div className="card pad">
              <h2 style={{ fontSize: 18, marginBottom: 10 }}>Details</h2>
              <dl style={{ display: "grid", gridTemplateColumns: "minmax(120px,auto) 1fr", gap: "8px 16px", margin: 0 }}>
                {rest.map((d) => (
                  <div key={d.key} style={{ display: "contents" }}>
                    <dt className="small muted" style={{ fontWeight: 700 }}>{d.label}</dt>
                    <dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{show(d)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          {listing.description ? (
            <div className="card pad">
              <h2 style={{ fontSize: 18, marginBottom: 6 }}>About this listing</h2>
              <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{listing.description}</p>
            </div>
          ) : null}
        </div>

        <aside className="col" style={{ gap: 12 }}>
          <div className="card pad col" style={{ gap: 10 }}>
            {listing.isOwner ? (
              <>
                <b>This is your listing</b>
                <Link href={`/my-business/${b.id}?tab=listings`} className="btn btn-ai">Manage in My Business</Link>
              </>
            ) : (
              <>
                <b>Interested?</b>
                <span className="small muted">Ask {b.name} about this - it goes straight to them.</span>
                <SendEnquiry businessId={b.id} businessName={b.name} signedIn={!!user} listingId={listing.id} returnTo={`/business-listings/${listing.id}`} />
              </>
            )}
          </div>
          <Link href={`/business/${b.id}`} className="card pad row" style={{ gap: 10, textDecoration: "none", alignItems: "center" }}>
            <span style={{ width: 48, height: 48, borderRadius: 12, flex: "none", background: bizCover ? `center/cover url(${bizCover})` : "linear-gradient(115deg,#8B4FEA,#2F7FE6)" }} />
            <span style={{ minWidth: 0 }}>
              <b style={{ display: "block" }}>{b.name}</b>
              <span className="small muted">{b.industryLabel ?? "Business"}{b.city ? ` · ${b.city}` : ""}</span>
              <span className="small" style={{ display: "block", color: "var(--vio)", fontWeight: 800 }}>View business →</span>
            </span>
          </Link>
        </aside>
      </div>
    </Shell>
  );
}
