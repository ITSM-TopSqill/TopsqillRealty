import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { CampaignCard } from "@/components/CampaignCard";
import type { Campaign } from "@/lib/types";

export const metadata = { title: "Campaigns" };
export const dynamic = "force-dynamic";

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ business?: string }> }) {
  const [user, token] = await Promise.all([getUser(), getToken()]);
  if (!user) redirect("/signin?next=/campaigns");
  const [{ items }, mine, sp] = await Promise.all([
    api<{ items: Campaign[] }>("/v1/campaigns", { token }).catch(() => ({ items: [] as Campaign[] })),
    api<{ items: { id: string; name: string }[] }>("/v1/business", { token }).catch(() => ({ items: [] as { id: string; name: string }[] })),
    searchParams,
  ]);
  const names = new Map(mine.items.map((b) => [b.id, b.name]));
  const chosen = sp.business && names.has(sp.business) ? sp.business : "";
  const shown = chosen ? items.filter((c) => c.businessId === chosen) : items;

  return (
    <Shell user={user} current="/my-business">
      <div className="spread" style={{ marginBottom: 16 }}>
        <div>
          <Link href="/my-business" className="back">← My Business</Link>
          <h1 style={{ fontSize: 26, marginTop: 6 }}>Campaigns</h1>
          <p className="muted small">Ads for your listings, with targeting, creatives and a lead forecast built for you.</p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <Link href="/campaigns/insights" className="btn btn-o">✨ Insights</Link>
          <Link href="/competitive-intelligence?tab=rivals" className="btn btn-o">🔍 Competitors</Link>
          <Link href="/campaigns/new" className="btn btn-ai">+ New campaign</Link>
        </div>
      </div>
      {mine.items.length > 1 && items.length ? (
        <nav className="row" aria-label="Show campaigns of" style={{ gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          {[{ id: "", name: "All businesses" }, ...mine.items].map((b) => (
            <Link key={b.id || "all"} href={b.id ? `/campaigns?business=${b.id}` : "/campaigns"} className={`chip${chosen === b.id ? " on" : ""}`} scroll={false}>{b.name}</Link>
          ))}
        </nav>
      ) : null}
      {shown.length ? (
        <div className="col">
          {shown.map((c) => <CampaignCard key={c.id} c={c} businessName={c.businessId ? names.get(c.businessId) : undefined} />)}
        </div>
      ) : items.length ? (
        <Empty title="No campaigns for this business" text="Create one, or choose another business above." action={<Link href="/campaigns/new" className="btn btn-ai">Create a campaign</Link>} />
      ) : (
        <Empty title="No campaigns yet" text="Pick one of your listings and a budget. You get the audience, ads in every format and a forecast before anything is spent."
          action={<Link href="/campaigns/new" className="btn btn-ai">Create a campaign</Link>} />
      )}
    </Shell>
  );
}
