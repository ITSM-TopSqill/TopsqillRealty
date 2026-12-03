import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { imageUrl } from "@/lib/format";
import { isSeller, isRealEstateSeller } from "@/lib/roles";
import type { Media } from "@/lib/types";

export const metadata = { title: "My Business" };
export const dynamic = "force-dynamic";

type MyBusiness = { id: string; name: string; status: string; cover: Media | null; recommendations: { industry: { label: string } } };
type Summary = { listings: Record<string, number>; leads: Record<string, number>; openJobs: number; openRequirementsInSector: number };

const sum = (o: Record<string, number> | undefined) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);

/** Everything a seller manages, one card per business - each business's leads, listings and jobs stay separate. */
export default async function MyBusinessPage() {
  const [user, token] = await Promise.all([getUser(), getToken()]);
  if (!user) redirect("/signin?next=/my-business");
  if (!isSeller(user)) redirect("/");

  const [{ items }, realEstate] = await Promise.all([
    api<{ items: MyBusiness[] }>("/v1/business", { token }).catch(() => ({ items: [] as MyBusiness[] })),
    api<{ total: number; last7Days: number }>("/v1/leads/stats?business=realestate", { token }).catch(() => null),
  ]);
  const summaries = await Promise.all(items.map((b) => api<Summary>(`/v1/business/${b.id}/summary`, { token }).catch(() => null)));
  const showRealEstate = isRealEstateSeller(user) || (realEstate?.total ?? 0) > 0;

  return (
    <Shell user={user} current="/my-business">
      <div className="spread" style={{ marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 26 }}>My Business</h1>
          <p className="muted small">Your businesses, their listings, leads, jobs and the buyer requirements that fit them.</p>
        </div>
        <Link href="/business/new" className="btn btn-ai">+ New business</Link>
      </div>

      {items.length || showRealEstate ? (
        <div className="lgrid">
          {items.map((b, i) => {
            const s = summaries[i];
            const cover = imageUrl(b.cover, "card");
            const newLeads = s?.leads?.new ?? 0;
            return (
              <Link key={b.id} href={`/my-business/${b.id}`} className="card" style={{ textDecoration: "none", overflow: "hidden", display: "flex", flexDirection: "column" }}>
                <div style={{ aspectRatio: "16/7", background: cover ? `center/cover url(${cover})` : "linear-gradient(115deg,#8B4FEA22,#2F7FE622)" }} />
                <div className="pad" style={{ display: "grid", gap: 6 }}>
                  <div className="spread" style={{ gap: 8 }}>
                    <b style={{ fontSize: 17 }}>{b.name}</b>
                    <span className="pill" style={b.status === "paused" ? { background: "var(--chip)", color: "var(--ink2)" } : { background: "#12B76A1f", color: "#0E8F5B" }}>
                      {b.status === "paused" ? "Paused" : "Active"}
                    </span>
                  </div>
                  <span className="small muted">{b.recommendations.industry.label}</span>
                  <div className="row small" style={{ gap: 12, flexWrap: "wrap", marginTop: 4 }}>
                    <span><b>{sum(s?.leads)}</b> leads{newLeads ? <span style={{ color: "#E5484D" }}> · {newLeads} new</span> : null}</span>
                    <span><b>{s?.listings?.active ?? 0}</b> live listings</span>
                    <span><b>{s?.openJobs ?? 0}</b> open jobs</span>
                  </div>
                </div>
              </Link>
            );
          })}
          {showRealEstate ? (
            <Link href="/my-business/real-estate" className="card" style={{ textDecoration: "none", overflow: "hidden", display: "flex", flexDirection: "column" }}>
              <div style={{ aspectRatio: "16/7", background: "linear-gradient(115deg,#2E9E90,#4A86D4)", display: "grid", placeItems: "center", fontSize: 40 }} aria-hidden>🏠</div>
              <div className="pad" style={{ display: "grid", gap: 6 }}>
                <b style={{ fontSize: 17 }}>Real estate</b>
                <span className="small muted">Your property listings, portal and ad leads, and lead sources</span>
                <div className="row small" style={{ gap: 12, marginTop: 4 }}>
                  <span><b>{realEstate?.total ?? 0}</b> leads</span>
                  <span><b>{realEstate?.last7Days ?? 0}</b> this week</span>
                </div>
              </div>
            </Link>
          ) : null}
        </div>
      ) : (
        <Empty title="No businesses yet" text="Create your business to list products and services, receive enquiries and buyer requirements, and post jobs."
          action={<Link href="/business/new" className="btn btn-ai">Create a business</Link>} />
      )}
    </Shell>
  );
}
