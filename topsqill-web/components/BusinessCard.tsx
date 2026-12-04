import Link from "next/link";
import { imageUrl } from "@/lib/format";
import type { PublicBusiness } from "@/lib/types";

/** One business, public card - browsing by business identity rather than by individual listing. */
export function BusinessCard({ business: b }: { business: PublicBusiness }) {
  const url = imageUrl(b.cover, "card");
  return (
    <Link href={`/business/${b.id}`} className="card lc" style={{ textDecoration: "none" }}>
      <div className="art">
        {url
          ? <img src={url} alt={b.name} loading="lazy" />
          : <div style={{ width: "100%", height: "100%", background: "var(--brand)", opacity: 0.15 }} />}
      </div>
      <div className="lb">
        <div className="lp">{b.name}</div>
        <div className="small muted">{b.industryLabel}</div>
        <div className="lf">
          <span style={{ flex: 1, minWidth: 0, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            View business →
          </span>
        </div>
      </div>
    </Link>
  );
}
