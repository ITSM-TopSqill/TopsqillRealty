import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Gallery } from "@/components/Gallery";
import { SendEnquiry } from "@/components/SendEnquiry";
import { BusinessListingViewPing } from "@/components/BusinessListingViewPing";
import { BusinessListingCard, GROUP_LABEL } from "@/components/BusinessListingCard";
import { imageUrl, timeAgo } from "@/lib/format";
import type { Media, PublicBusinessListing } from "@/lib/types";

export const dynamic = "force-dynamic";

type Detail = { key: string; label: string; type: string; value: unknown };
type BusinessListing = {
  id: string; name: string; description: string | null; fieldGroup: string; status: string; createdAt: string;
  summary: string; details: Detail[]; media: Media[]; isOwner: boolean;
  business: {
    id: string; name: string; city: string | null; address: string | null; description: string | null; products: string | null;
    website: string | null; foundedYear: number | null; registrationNo: string | null;
    industryLabel: string | null; status: string; media: Media[]; cover: Media | null;
  };
  more: PublicBusinessListing[];
};

const GROUP_ICON: Record<string, string> = { product: "📦", project_service: "🛠️", course: "🎓", appointment: "🩺", vehicle: "🚗", booking: "🎟️" };
/** Short, scannable facts shown as chips under the title, when the seller filled them in. */
const FACT_KEYS = ["stockStatus", "availability", "location", "timings", "mode", "condition", "duration", "durationOrDates", "turnaroundTime", "serviceArea", "bookingMode"];

/** "₹1,200" for the price fields, "In stock" for a select value, the date for a date, the text as typed otherwise. */
function show(d: Detail): string {
  if (d.type === "number" && /inr$/i.test(d.key)) return `₹${Number(d.value).toLocaleString("en-IN")}`;
  if (d.type === "select") { const s = String(d.value).replace(/_/g, " "); return s[0].toUpperCase() + s.slice(1); }
  if (d.type === "date") return new Date(String(d.value)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  return String(d.value);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = await api<BusinessListing>(`/v1/business/public-listings/${id}`).catch(() => null);
  if (!l) return { title: "Listing not found" };
  const title = `${l.name} - ${l.business.name}`;
  const description = (l.description ?? l.summary ?? "").slice(0, 160) || `${l.name} from ${l.business.name} on Topsqill.ai.`;
  const image = imageUrl(l.media[0] ?? l.business.media[0], "large");
  return { title, description, openGraph: { title, description, images: image ? [image] : [] } };
}

/** One business listing's own page: photos, the facts that matter, every detail, the seller behind it, and more from them. */
export default async function BusinessListingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ad?: string; utm_source?: string }> }) {
  const [{ id }, { ad, utm_source: adSource }, user, token] = await Promise.all([params, searchParams, getUser(), getToken()]);
  const listing = await api<BusinessListing>(`/v1/business/public-listings/${id}`, { token }).catch(() => null);
  if (!listing) notFound();
  const b = listing.business;
  const price = listing.details.find((d) => d.type === "number" && /inr$/i.test(d.key) && !/compare/i.test(d.key));
  const compareAt = listing.details.find((d) => d.key === "compareAtPriceInr");
  const facts = FACT_KEYS.map((k) => listing.details.find((d) => d.key === k)).filter((d): d is Detail => !!d);
  const rest = listing.details.filter((d) => d !== price && d !== compareAt && !facts.includes(d));
  // A listing without photos of its own borrows the business's, so the page never opens on a blank box.
  const photos = listing.media.length ? listing.media : b.media;
  const borrowed = !listing.media.length && b.media.length > 0;
  const bizCover = imageUrl(b.cover, "thumb");
  const place = [b.address, b.city].filter(Boolean).join(", ");

  return (
    <Shell user={user} current="/listings">
      <BusinessListingViewPing id={listing.id} />
      <Link href={`/business/${b.id}`} className="small muted">← {b.name}</Link>

      {listing.isOwner && (listing.status !== "active" || b.status !== "active" || !listing.media.length) ? (
        <div className="card pad" role="status" style={{ margin: "10px 0", borderLeft: "4px solid #E08A00" }}>
          <b>{listing.status !== "active" || b.status !== "active" ? "Only you can see this." : "Add photos to this listing."}</b>{" "}
          <span className="small muted">
            {b.status !== "active" ? "The business is paused." : listing.status !== "active" ? "This listing is unpublished." : "Buyers are seeing your business's photos instead."}{" "}
            <Link href={`/my-business/${b.id}?tab=listings`}>Edit it in My Business</Link>
          </span>
        </div>
      ) : null}

      <div className="detail2" style={{ marginTop: 10 }}>
        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          <div className="card" style={{ overflow: "hidden" }}>
            {photos.length ? (
              <div style={{ position: "relative" }}>
                <Gallery media={photos} title={listing.name} />
                {borrowed ? <span className="pill" style={{ position: "absolute", left: 12, top: 12, background: "rgba(20,16,40,.65)", color: "#fff" }}>Photos from {b.name}</span> : null}
              </div>
            ) : (
              <div aria-hidden style={{ aspectRatio: "16/7", display: "grid", placeItems: "center", background: "linear-gradient(125deg,#8B4FEA22,#E5487A1f,#2F7FE622)" }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 56 }}>{GROUP_ICON[listing.fieldGroup] ?? "🏷️"}</div>
                  <div className="small muted" style={{ fontWeight: 700 }}>{GROUP_LABEL[listing.fieldGroup] ?? "Listing"}</div>
                </div>
              </div>
            )}
            <div className="pad">
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <span className="pill">{GROUP_ICON[listing.fieldGroup] ?? ""} {GROUP_LABEL[listing.fieldGroup] ?? listing.fieldGroup}</span>
                {b.industryLabel ? <span className="pill" style={{ background: "var(--chip)" }}>{b.industryLabel}</span> : null}
              </div>
              <h1 style={{ fontSize: 28, margin: "10px 0 4px" }}>{listing.name}</h1>
              {price ? (
                <div className="row" style={{ gap: 10, alignItems: "baseline" }}>
                  <span style={{ font: '800 28px/1.2 "Bricolage Grotesque", system-ui, sans-serif' }}>{show(price)}</span>
                  {compareAt && Number(compareAt.value) > Number(price.value) ? (
                    <>
                      <s className="muted">{show(compareAt)}</s>
                      <span className="pill" style={{ background: "#12B76A1f", color: "#0E8F5B" }}>
                        {Math.round((1 - Number(price.value) / Number(compareAt.value)) * 100)}% off
                      </span>
                    </>
                  ) : null}
                </div>
              ) : <div className="muted small">Price on request</div>}
              {facts.length ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 12 }}>
                  {facts.map((f) => <span key={f.key} className="tag">{f.label}: <b>{show(f)}</b></span>)}
                </div>
              ) : null}
              <p className="small muted" style={{ marginTop: 12 }}>
                From <Link href={`/business/${b.id}`} style={{ fontWeight: 700 }}>{b.name}</Link>{b.city ? ` · ${b.city}` : ""} · listed {timeAgo(listing.createdAt)}
              </p>
            </div>
          </div>

          <div className="card pad">
            <h2 style={{ fontSize: 18, marginBottom: 6 }}>About this {GROUP_LABEL[listing.fieldGroup]?.toLowerCase() ?? "listing"}</h2>
            {listing.description
              ? <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{listing.description}</p>
              : <p className="small muted" style={{ margin: 0 }}>{b.name} hasn&apos;t added a description yet. Send them an enquiry to ask about sizes, options or delivery.</p>}
          </div>

          {rest.length ? (
            <div className="card pad">
              <h2 style={{ fontSize: 18, marginBottom: 10 }}>Details</h2>
              <dl style={{ display: "grid", gridTemplateColumns: "minmax(120px,auto) 1fr", gap: "10px 16px", margin: 0 }}>
                {rest.map((d) => (
                  <div key={d.key} style={{ display: "contents" }}>
                    <dt className="small muted" style={{ fontWeight: 700 }}>{d.label}</dt>
                    <dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{show(d)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <div className="card pad">
            <h2 style={{ fontSize: 18, marginBottom: 10 }}>About the seller</h2>
            <div className="row" style={{ gap: 12, alignItems: "center" }}>
              <span style={{ width: 56, height: 56, borderRadius: 14, flex: "none", background: bizCover ? `center/cover url(${bizCover})` : "linear-gradient(115deg,#8B4FEA,#2F7FE6)" }} />
              <div style={{ minWidth: 0 }}>
                <Link href={`/business/${b.id}`} style={{ fontWeight: 800, fontSize: 16 }}>{b.name}</Link>
                <div className="small muted">{b.industryLabel ?? "Business"}{place ? ` · ${place}` : ""}</div>
              </div>
            </div>
            {b.description ? <p className="small" style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>{b.description.slice(0, 400)}{b.description.length > 400 ? "…" : ""}</p> : null}
            {b.products && !b.description ? <p className="small" style={{ marginTop: 10 }}>{b.products}</p> : null}
            <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              {b.foundedYear ? <span className="pill">Est. {b.foundedYear}</span> : null}
              {b.registrationNo ? <span className="pill">Reg. {b.registrationNo}</span> : null}
              {b.website ? <a href={b.website} target="_blank" rel="noopener noreferrer" className="pill">🔗 Website</a> : null}
              <Link href={`/business/${b.id}`} className="pill" style={{ color: "var(--vio)" }}>View business →</Link>
            </div>
          </div>
        </div>

        <aside className="col" style={{ gap: 12, position: "sticky", top: 76 }}>
          <div className="card pad col" style={{ gap: 10 }}>
            {price ? <div style={{ font: '800 24px/1.2 "Bricolage Grotesque", system-ui, sans-serif' }}>{show(price)}</div> : null}
            {listing.isOwner ? (
              <>
                <b>This is your listing</b>
                <Link href={`/my-business/${b.id}?tab=listings`} className="btn btn-ai">Edit in My Business</Link>
              </>
            ) : (
              <>
                <b>Interested?</b>
                <span className="small muted">Ask {b.name} about price, options or delivery - it goes straight to them.</span>
                <SendEnquiry businessId={b.id} businessName={b.name} signedIn={!!user} listingId={listing.id} campaignId={ad} adSource={adSource}
                  returnTo={`/business-listings/${listing.id}${ad ? `?ad=${encodeURIComponent(ad)}` : ""}`} />
              </>
            )}
          </div>
        </aside>
      </div>

      {listing.more.length ? (
        <section style={{ marginTop: 24 }}>
          <div className="spread" style={{ marginBottom: 12 }}>
            <h2 style={{ fontSize: 20 }}>More from {b.name}</h2>
            <Link href={`/business/${b.id}`} className="small" style={{ fontWeight: 700 }}>See all →</Link>
          </div>
          <div className="lgrid">
            {listing.more.map((m) => <BusinessListingCard key={m.id} listing={m} />)}
          </div>
        </section>
      ) : null}
    </Shell>
  );
}
