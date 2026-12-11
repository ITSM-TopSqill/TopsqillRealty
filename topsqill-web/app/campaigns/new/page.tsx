import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { NewCampaignTabs } from "@/components/NewCampaignTabs";
import type { CampaignListing } from "@/components/BusinessCampaignForm";
import type { MyListing } from "@/lib/types";

export const metadata = { title: "New campaign" };
export const dynamic = "force-dynamic";

type MyBusiness = {
  id: string; name: string; city: string | null; industryId: string;
  recommendations: { industry: { label: string; sector: string }; objectives: string[] };
};

/**
 * The campaign studio, for one business at a time. Which business: `?business=`, else the one a
 * `?listing=` property belongs to, else the member's only business - with several, they pick.
 */
export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ listing?: string; business?: string; item?: string; plan?: string }> }) {
  const [{ listing, business: askedBusiness, item, plan: planId }, user, token] = await Promise.all([searchParams, getUser(), getToken()]);
  if (!user) redirect("/signin?next=/campaigns/new");

  const [{ items: businesses }, { items: properties }] = await Promise.all([
    api<{ items: MyBusiness[] }>("/v1/business", { token }).catch(() => ({ items: [] as MyBusiness[] })),
    api<{ items: (MyListing & { businessId?: string | null })[] }>("/v1/listings/mine", { token }).catch(() => ({ items: [] as (MyListing & { businessId?: string | null })[] })),
  ]);
  const fromListing = listing ? properties.find((l) => l.id === listing)?.businessId : null;
  const chosen = businesses.find((b) => b.id === (askedBusiness ?? fromListing)) ?? (businesses.length === 1 ? businesses[0] : null);

  if (!chosen) {
    return (
      <Shell user={user} current="/my-business">
        <h1 style={{ fontSize: 26, margin: "6px 0" }}>New campaign</h1>
        {businesses.length ? (
          <>
            <p className="muted small" style={{ marginBottom: 16 }}>Which business is this campaign for?</p>
            <div className="lgrid">
              {businesses.map((b) => (
                <Link key={b.id} href={`/campaigns/new?business=${b.id}`} className="card pad" style={{ textDecoration: "none" }}>
                  <b>{b.name}</b>
                  <div className="small muted">{b.recommendations.industry.label}{b.city ? ` · ${b.city}` : ""}</div>
                </Link>
              ))}
            </div>
          </>
        ) : (
          <Empty title="Create your business first" text="Campaigns promote a business's own listings, and their leads land on that business's board."
            action={<Link href="/business/new" className="btn btn-ai">Create a business</Link>} />
        )}
      </Shell>
    );
  }

  const realty = chosen.recommendations.industry.sector === "realty";
  const ownListings = realty ? [] : await api<{ items: CampaignListing[] }>(`/v1/business/${chosen.id}/listings`, { token }).catch(() => ({ items: [] as CampaignListing[] })).then((r) => r.items);
  const liveProperties = properties.filter((l) => l.status === "active" && l.businessId === chosen.id);
  // Running a marketing plan: the studio starts from its goal, budget, days and listing.
  const plan = planId ? await api<{ id: string; businessId: string; name: string; objective: string; budgetInr: number; days: number; businessListingId: string | null; notes: string | null; campaignId?: string | null }>(`/v1/business/campaigns/${encodeURIComponent(planId)}`, { token }).catch(() => null) : null;
  const usePlan = plan && plan.businessId === chosen.id && !plan.campaignId ? plan : null;

  return (
    <Shell user={user} current="/my-business">
      <Link href={`/my-business/${chosen.id}?tab=campaigns`} className="small muted">← {chosen.name} · Campaigns</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>Campaign studio</h1>
      <p className="muted small" style={{ marginBottom: 16, maxWidth: "70ch" }}>
        Promote one of {chosen.name}&apos;s {realty ? "properties" : "listings"}, or run ads from a photo or video. The studio writes the ads
        for Facebook, Instagram and Google, and the leads land on {chosen.name}&apos;s Leads tab. Nothing is spent until you launch.
      </p>
      {usePlan ? (
        <div className="card pad" style={{ borderLeft: "4px solid #7B3DFF", marginBottom: 12 }}>
          <b>From your plan: {usePlan.name}</b>
          <p className="small muted" style={{ margin: "4px 0 0" }}>Goal {usePlan.objective} · ₹{usePlan.budgetInr.toLocaleString("en-IN")} over {usePlan.days} days. Filled in below; change anything before you build it.</p>
        </div>
      ) : null}
      <NewCampaignTabs listings={liveProperties} preselect={listing ?? item ?? usePlan?.businessListingId ?? undefined}
        plan={usePlan ? { id: usePlan.id, goal: usePlan.objective, budgetInr: usePlan.budgetInr, days: usePlan.days, notes: usePlan.notes } : undefined}
        business={{ id: chosen.id, name: chosen.name, city: chosen.city, objectives: chosen.recommendations.objectives, listings: ownListings, realty }} />
    </Shell>
  );
}
