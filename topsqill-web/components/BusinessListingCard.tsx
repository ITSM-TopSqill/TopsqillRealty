import Link from "next/link";
import { imageUrl, timeAgo } from "@/lib/format";
import type { PublicBusinessListing } from "@/lib/types";

export const GROUP_LABEL: Record<string, string> = {
  product: "Product", project_service: "Service / project", course: "Course", appointment: "Appointment-based service", vehicle: "Vehicle", booking: "Booking",
};

/** One business listing, public card - styled to match ListingCard (real estate) for a consistent feed. */
export function BusinessListingCard({ listing: l }: { listing: PublicBusinessListing }) {
  const url = imageUrl(l.cover, "card");
  const [primary, ...rest] = (l.summary ?? "").split(" · ");
  return (
    <Link href={`/business/${l.businessId}`} className="card lc" style={{ textDecoration: "none" }}>
      <div className="art">
        {url
          ? <img src={url} alt={l.name} loading="lazy" />
          : <div style={{ width: "100%", height: "100%", background: "var(--brand)", opacity: 0.15 }} />}
        <span className="pill" style={{ position: "absolute", left: 12, top: 12, background: "rgba(255,255,255,.94)", color: "#1F1D33" }}>
          {GROUP_LABEL[l.fieldGroup] ?? l.fieldGroup}
        </span>
      </div>
      <div className="lb">
        {primary ? <div className="lp">{primary}</div> : null}
        <div className="lt">{l.name}</div>
        <div className="small muted">🏢 {l.businessName}</div>
        {rest.length ? (
          <div className="spec">
            {rest.map((r, i) => <span key={i}>{r}</span>)}
          </div>
        ) : null}
        <div className="lf">
          <span style={{ flex: 1, minWidth: 0, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            View business →
          </span>
          <span className="muted small">{timeAgo(l.createdAt)}</span>
        </div>
      </div>
    </Link>
  );
}
