import Link from "next/link";
import type { PublicBusinessListing } from "@/lib/types";

export const GROUP_LABEL: Record<string, string> = {
  product: "Product", project_service: "Service / project", course: "Course", appointment: "Appointment-based service", vehicle: "Vehicle", booking: "Booking",
};

/** One business listing, public card - the generic-business analogue of ListingCard for real estate. */
export function BusinessListingCard({ listing: l }: { listing: PublicBusinessListing }) {
  return (
    <Link href={`/business/${l.businessId}`} className="card pad" style={{ display: "grid", gap: 4, color: "inherit" }}>
      <div className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontSize: 16 }}>{l.name}</b>
        <span className="pill small">{GROUP_LABEL[l.fieldGroup] ?? l.fieldGroup}</span>
      </div>
      <div style={{ fontWeight: 700 }}>{l.businessName}</div>
      {l.summary ? <div className="small muted">{l.summary}</div> : null}
      {l.description ? <p className="small muted" style={{ margin: 0 }}>{l.description.length > 140 ? `${l.description.slice(0, 137)}…` : l.description}</p> : null}
      <span className="small" style={{ color: "var(--vio)", fontWeight: 800 }}>View business →</span>
    </Link>
  );
}
