import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { BusinessListingsPanel } from "@/components/BusinessListingsPanel";
import { BrochureTab } from "@/components/BrochureTab";
import { LeadsOverview } from "@/components/LeadsOverview";
import { StatusToggle } from "@/components/StatusToggle";
import { DeleteButton } from "@/components/DeleteButton";
import { imageUrl, inr, timeAgo, stageLabel, LEAD_STAGES } from "@/lib/format";
import { isSeller } from "@/lib/roles";
import { CampaignCard } from "@/components/CampaignCard";
import { AutopilotSwitch } from "@/components/AutopilotSwitch";
import type { Media, Job, Paged, PublicBusinessRequirement, MyListing, Campaign, Project } from "@/lib/types";

export const dynamic = "force-dynamic";

type Business = {
  id: string; name: string; status: string; isOwner: boolean; description: string | null; products: string | null;
  city: string | null; address: string | null; website: string | null; cover: Media | null;
  recommendations: { industry: { label: string; sector: string }; objectives: string[]; conversionEvents: string[]; dashboardKpis: string[]; sensitive: boolean; complianceNote: string | null };
};
type Summary = {
  realty?: boolean; listings: Record<string, number>; leads: Record<string, number>; openJobs: number; openRequirementsInSector: number;
  campaigns?: { byStatus: Record<string, number>; spendInr: number; leads: number; plans: number };
};
type Plan = { id: string; name: string; objective: string; conversionEvent: string; budgetInr: number; days: number; status: string; campaignId?: string | null };

const TABS = [
  ["overview", "Overview"], ["listings", "Listings"], ["leads", "Leads"], ["campaigns", "Campaigns"], ["requirements", "Buyer requirements"], ["jobs", "Jobs"], ["brochure", "Brochure"], ["analytics", "Analytics"],
] as const;
type Tab = (typeof TABS)[number][0];

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = await getToken();
  const b = await api<Business>(`/v1/business/${id}`, { token }).catch(() => null);
  return { title: b ? `${b.name} · My Business` : "My Business" };
}

/** One business's own dashboard: its details, listings, leads, buyer requirements, jobs and numbers - never another business's. */
export default async function BusinessDashboard({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; lead?: string }>;
}) {
  const [{ id }, sp, user, token] = await Promise.all([params, searchParams, getUser(), getToken()]);
  if (!user) redirect(`/signin?next=/my-business/${id}`);
  if (!isSeller(user)) redirect("/");
  const business = await api<Business>(`/v1/business/${id}`, { token }).catch(() => null);
  if (!business?.isOwner) notFound();

  const tab: Tab = (TABS.find(([t]) => t === sp.tab)?.[0] ?? (sp.lead ? "leads" : "overview"));
  const summary = await api<Summary>(`/v1/business/${id}/summary`, { token }).catch(() => null);
  const cover = imageUrl(business.cover, "card");
  const totalLeads = Object.values(summary?.leads ?? {}).reduce((a, b) => a + b, 0);
  // Real estate is one kind of business: its listings are properties and its leads move through site visits.
  const realty = business.recommendations.industry.sector === "realty";
  const kind = realty ? "realestate" : "business";

  return (
    <Shell user={user} current="/my-business">
      <Link href="/my-business" className="small muted">← My Business</Link>
      <div className="card" style={{ margin: "8px 0 14px", overflow: "hidden" }}>
        <div className="row pad" style={{ gap: 14, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ width: 64, height: 64, borderRadius: 14, flex: "none", background: cover ? `center/cover url(${cover})` : "linear-gradient(115deg,#8B4FEA,#2F7FE6)" }} />
          <div style={{ flex: 1, minWidth: 180 }}>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <h1 style={{ fontSize: 24 }}>{business.name}</h1>
              <span className="pill" style={business.status === "paused" ? { background: "var(--chip)", color: "var(--ink2)" } : { background: "#12B76A1f", color: "#0E8F5B" }}>
                {business.status === "paused" ? "Paused" : "Active"}
              </span>
            </div>
            <div className="small muted">{business.recommendations.industry.label}{business.city ? ` · ${business.city}` : ""}</div>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Link href={`/business/${id}`} className="btn btn-o sm">View public page</Link>
            <Link href={`/my-business/${id}/edit`} className="btn btn-o sm">Edit</Link>
            <StatusToggle path={`/v1/business/${id}/status`} current={business.status} options={[
              { value: "paused", label: "Pause", confirm: "Pause this business? It disappears from public browsing and stops getting buyer-requirement alerts until you reactivate it." },
              { value: "active", label: "Reactivate" },
            ]} />
            <DeleteButton path={`/v1/business/${id}`} what={business.name} redirectTo="/my-business"
              warning="Its listings, jobs (with their applications), leads and wall posts are deleted too. To hide it for a while instead, use Pause." />
          </div>
        </div>
        <nav className="row" style={{ gap: 4, padding: "0 12px", borderTop: "1px solid var(--line)", overflowX: "auto" }} aria-label="Business sections">
          {TABS.map(([t, label]) => (
            <Link key={t} href={`/my-business/${id}?tab=${t}`} aria-current={tab === t ? "page" : undefined}
              style={{ padding: "12px 10px", fontWeight: 700, fontSize: 14, whiteSpace: "nowrap", color: tab === t ? "var(--vio)" : "var(--ink2)", borderBottom: `2px solid ${tab === t ? "var(--vio)" : "transparent"}` }}>
              {label}{t === "leads" && summary?.leads?.new ? ` (${summary.leads.new} new)` : ""}
            </Link>
          ))}
        </nav>
      </div>

      {business.status === "paused" ? (
        <div className="card pad" role="status" style={{ marginBottom: 14, borderLeft: "4px solid #E08A00" }}>
          <b>This business is paused.</b> <span className="small muted">It's hidden from Business browsing, its listings and jobs are off the public boards, and it gets no buyer-requirement alerts. Reactivate it to go live again.</span>
        </div>
      ) : null}

      {tab === "overview" ? (
        <div className="g2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
          {[
            ["Live listings", summary?.listings?.active ?? 0, `/my-business/${id}?tab=listings`],
            ["Leads", totalLeads, `/my-business/${id}?tab=leads`],
            ["New leads", summary?.leads?.new ?? 0, `/my-business/${id}?tab=leads`],
            ["Ads running", summary?.campaigns?.byStatus?.active ?? 0, `/my-business/${id}?tab=campaigns`],
            ["Open jobs", summary?.openJobs ?? 0, `/my-business/${id}?tab=jobs`],
            ["Open buyer requirements in your industry", summary?.openRequirementsInSector ?? 0, `/my-business/${id}?tab=requirements`],
          ].map(([label, n, href]) => (
            <Link key={String(label)} href={href as string} className="card pad" style={{ textDecoration: "none" }}>
              <div className="small muted" style={{ fontWeight: 700 }}>{label as string}</div>
              <div style={{ font: '800 28px/1 "Bricolage Grotesque", system-ui, sans-serif', marginTop: 6 }}>{n as number}</div>
            </Link>
          ))}
          {business.description ? (
            <div className="card pad" style={{ gridColumn: "1 / -1" }}>
              <div className="small muted" style={{ fontWeight: 700 }}>About</div>
              <p style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{business.description}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "listings" ? (realty ? <PropertiesTab id={id} token={token} /> : <BusinessListingsPanel businessId={id} />) : null}

      {tab === "leads" ? (
        <>
          <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
            <Link href={`/my-business/${id}/sources`} className="btn btn-o sm">🔌 Lead sources &amp; API (portals, tools, website)</Link>
            {realty ? <Link href="/customer-intelligence" className="btn btn-o sm">🎯 Customer Intelligence</Link> : null}
          </div>
          <LeadsOverview token={token} scope={id} kind={kind} openLeadId={sp.lead}
            emptyText={realty
              ? "Enquiries on your properties, from your ads, portals and WhatsApp land here."
              : "When a buyer sends an enquiry from your business page, one of its listings, or one of your ads, it lands here - only on this business's board."}
            emptyAction={<Link href={`/my-business/${id}?tab=campaigns`} className="btn btn-o">Run a campaign</Link>} />
        </>
      ) : null}

      {tab === "campaigns" ? <CampaignsTab business={business} token={token} realty={realty} /> : null}

      {tab === "requirements" ? (realty
        ? <Empty title="Buyer requirements for property" text="Buyers post what they want to buy or rent, and we match them to your properties automatically."
            action={<Link href="/requirements?sector=realty" className="btn btn-ai">See property requirements</Link>} />
        : <RequirementsTab sector={business.recommendations.industry.sector} label={business.recommendations.industry.label} />) : null}
      {tab === "jobs" ? <JobsTab id={id} token={token} /> : null}

      {tab === "brochure" ? <BrochureTab businessId={id} /> : null}

      {tab === "analytics" ? (
        <div className="col" style={{ gap: 12 }}>
          <div className="card pad">
            <h2 style={{ fontSize: 18, marginBottom: 10 }}>Leads by stage</h2>
            {totalLeads ? (
              <div className="col" style={{ gap: 8 }}>
                {LEAD_STAGES[kind].map((s) => {
                  const n = summary?.leads?.[s] ?? 0;
                  return (
                    <div key={s} className="row" style={{ gap: 10 }}>
                      <span className="small" style={{ width: 96, fontWeight: 700 }}>{stageLabel(s, kind)}</span>
                      <span style={{ flex: 1, height: 10, borderRadius: 6, background: "var(--chip)", overflow: "hidden" }}>
                        <i style={{ display: "block", height: "100%", width: `${(n / totalLeads) * 100}%`, background: "var(--vio)" }} />
                      </span>
                      <span className="small" style={{ width: 28, textAlign: "right" }}>{n}</span>
                    </div>
                  );
                })}
                <p className="small muted" style={{ marginTop: 6 }}>
                  Conversion rate: <b>{Math.round(((summary?.leads?.booked ?? 0) / totalLeads) * 100)}%</b> of leads converted.
                </p>
              </div>
            ) : <p className="small muted">No leads yet, so nothing to chart.</p>}
          </div>
          <div className="card pad">
            <h2 style={{ fontSize: 18, marginBottom: 6 }}>Campaigns</h2>
            {summary?.campaigns && Object.keys(summary.campaigns.byStatus).length ? (
              <p className="small">
                {summary.campaigns.byStatus.active ?? 0} running · ₹{summary.campaigns.spendInr.toLocaleString("en-IN")} spent · {summary.campaigns.leads} leads from ads
                {summary.campaigns.leads ? ` · ₹${Math.round(summary.campaigns.spendInr / summary.campaigns.leads).toLocaleString("en-IN")} per lead` : ""}
              </p>
            ) : <p className="small muted">No ads yet. <Link href={`/my-business/${id}?tab=campaigns`}>Run your first campaign</Link>.</p>}
          </div>
          <div className="card pad">
            <h2 style={{ fontSize: 18, marginBottom: 6 }}>Listings</h2>
            <p className="small">{summary?.listings?.active ?? 0} live · {summary?.listings?.paused ?? 0} paused · {summary?.listings?.draft ?? 0} draft</p>
            <p className="small muted" style={{ marginTop: 8 }}>Profile views, listing views and search appearances are coming with reviews and ratings in the next phase.</p>
          </div>
        </div>
      ) : null}
    </Shell>
  );
}

async function RequirementsTab({ sector, label }: { sector: string; label: string }) {
  const list = await api<Paged<PublicBusinessRequirement>>(`/v1/business/requirements?sector=${encodeURIComponent(sector)}&limit=30`)
    .catch(() => ({ items: [] as PublicBusinessRequirement[], nextCursor: null }));
  if (!list.items.length) {
    return <Empty title="No open buyer requirements in your industry yet" text={`When a buyer posts a requirement for ${label.toLowerCase()} and similar businesses, it shows up here - and your business may be notified directly.`} />;
  }
  return (
    <div className="col">
      {list.items.map((r) => {
        const budget = r.maxBudgetInr ? (r.minBudgetInr ? `${inr(r.minBudgetInr)} – ${inr(r.maxBudgetInr)}` : `Up to ${inr(r.maxBudgetInr)}`) : "Budget open";
        return (
          <article key={r.id} className="card pad">
            <b style={{ fontSize: 16 }}>{r.summary || "A buyer requirement"}</b>
            <div className="small muted" style={{ marginTop: 2 }}>{budget}{r.city ? ` · ${r.city}` : ""}{r.timeline ? ` · ${r.timeline}` : ""} · posted {timeAgo(r.createdAt)}</div>
            {r.note ? <p className="small" style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>{r.note}</p> : null}
          </article>
        );
      })}
      <p className="small muted">Responding to requirements with an offer is coming in a later phase.</p>
    </div>
  );
}

async function JobsTab({ id, token }: { id: string; token: string | null | undefined }) {
  const { items } = await api<{ items: Job[] }>(`/v1/jobs/mine?business=${encodeURIComponent(id)}`, { token }).catch(() => ({ items: [] as Job[] }));
  return (
    <div className="col">
      <div className="spread">
        <h2 style={{ fontSize: 18 }}>Jobs</h2>
        <Link href={`/jobs/new?business=${id}`} className="btn btn-ai sm">+ Post a job</Link>
      </div>
      {items.length ? items.map((j) => (
        <div key={j.id} className="card pad spread" style={{ gap: 10, flexWrap: "wrap" }}>
          <div>
            <Link href={`/jobs/${j.id}`} style={{ fontWeight: 800 }}>{j.title}</Link>
            <div className="small muted">{j.city} · {j.applicantCount} applicant{j.applicantCount === 1 ? "" : "s"} · <b>{j.status}</b></div>
          </div>
          <span className="row" style={{ gap: 6 }}>
            <Link href={`/jobs/${j.id}/edit`} className="btn btn-o sm">Edit</Link>
            {j.status !== "closed" ? (
              <StatusToggle path={`/v1/jobs/${j.id}`} method="PATCH" current={j.status ?? "open"} options={[
                { value: "open", label: "Reopen" }, { value: "paused", label: "Pause" },
                { value: "closed", label: "Close", confirm: "Close this job? It leaves the jobs board for good; applicants keep their applications." },
              ]} />
            ) : null}
            <DeleteButton path={`/v1/jobs/${j.id}`} what={`the job "${j.title}"`} warning="Its applications are deleted too." refresh={["/jobs"]} />
          </span>
        </div>
      )) : <Empty title="No jobs posted for this business" text="Post a role and it shows on the jobs board with this business as the employer." />}
    </div>
  );
}

/** A real estate business's listings are its properties and projects, managed with the full property form. */
async function PropertiesTab({ id, token }: { id: string; token: string | null | undefined }) {
  const [{ items }, projects] = await Promise.all([
    api<{ items: MyListing[] }>(`/v1/listings/mine?business=${encodeURIComponent(id)}`, { token }).catch(() => ({ items: [] as MyListing[] })),
    api<{ items: (Project & { businessId?: string | null })[] }>("/v1/ai/projects/mine", { token }).catch(() => ({ items: [] as (Project & { businessId?: string | null })[] })),
  ]);
  const mine = projects.items.filter((p) => p.businessId === id);
  return (
    <div className="col">
      <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ fontSize: 18 }}>Properties</h2>
        <span className="row" style={{ gap: 6 }}>
          <Link href={`/projects/new?business=${id}`} className="btn btn-o sm">+ Import a project</Link>
          <Link href={`/listings/new?business=${id}`} className="btn btn-ai sm">+ Add a property</Link>
        </span>
      </div>
      {items.length ? items.map((l) => (
        <div key={l.id} className="card pad spread" style={{ gap: 10, flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <Link href={`/listings/${l.id}`} style={{ fontWeight: 800 }}>{l.title}</Link>
            <div className="small muted">
              {l.priceInr ? `${inr(l.priceInr)} · ` : ""}{l.locality}, {l.city} · <b>{l.status}</b> · {l.viewCount} views · {l.leadCount} leads
            </div>
          </div>
          <span className="row" style={{ gap: 6 }}>
            <Link href={`/listings/${l.id}/edit`} className="btn btn-o sm">Edit</Link>
            {l.status === "active" ? <Link href={`/campaigns/new?listing=${l.id}`} className="btn btn-o sm">📣 Promote</Link> : null}
          </span>
        </div>
      )) : <Empty title="No properties yet" text="Add a flat, villa, plot or office - buyers find it in Business → Real Estate and in search." />}
      {mine.length ? (
        <>
          <h2 style={{ fontSize: 18, marginTop: 12 }}>Projects</h2>
          {mine.map((p) => (
            <div key={p.id} className="card pad spread" style={{ gap: 10, flexWrap: "wrap" }}>
              <div>
                <Link href={`/projects/${p.id}`} style={{ fontWeight: 800 }}>{p.name}</Link>
                <div className="small muted">{p.locality}, {p.city} · {p.published ? "published" : "draft"}</div>
              </div>
              <Link href={`/projects/${p.id}/edit`} className="btn btn-o sm">Edit</Link>
            </div>
          ))}
        </>
      ) : null}
    </div>
  );
}

/** This business's ad campaigns (any industry, real estate included) and its draft marketing plans. */
async function CampaignsTab({ business, token, realty }: { business: Business; token: string | null | undefined; realty: boolean }) {
  const id = business.id;
  const r = business.recommendations;
  const [{ items }, plans] = await Promise.all([
    api<{ items: Campaign[] }>(`/v1/campaigns?business=${encodeURIComponent(id)}`, { token }).catch(() => ({ items: [] as Campaign[] })),
    api<{ items: Plan[] }>(`/v1/business/${id}/campaigns`, { token }).catch(() => ({ items: [] as Plan[] })),
  ]);
  const spend = items.reduce((a, c) => a + (c.spendInr ?? 0), 0);
  const leads = items.reduce((a, c) => a + (c.leadsCount ?? 0), 0);
  return (
    <div className="col">
      <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <h2 style={{ fontSize: 18 }}>Campaigns</h2>
          <p className="small muted">
            Ads on Facebook, Instagram and Google for {business.name}. Leads from them land on this business&apos;s Leads tab.
            {items.length ? ` ₹${spend.toLocaleString("en-IN")} spent · ${leads} leads${leads ? ` · ₹${Math.round(spend / leads).toLocaleString("en-IN")} per lead` : ""}.` : ""}
          </p>
        </div>
        <Link href={`/campaigns/new?business=${id}`} className="btn btn-ai">+ New campaign</Link>
      </div>

      <AutopilotSwitch businessId={id} />

      {r.sensitive ? (
        <div className="card pad" style={{ borderLeft: "4px solid #E08A00" }}>
          <b>⚠️ Extra ad-policy restrictions apply</b>
          <p className="small" style={{ marginTop: 4 }}>{r.complianceNote}</p>
        </div>
      ) : null}

      {items.length ? (
        <div className="col" style={{ gap: 8 }}>{items.map((c) => <CampaignCard key={c.id} c={c} />)}</div>
      ) : (
        <Empty title="No campaigns yet"
          text={realty ? "Promote a property or project: we write the ads, target buyers around it, and send the leads here." : `Pick one of your listings: we write the ads from its photos and details, target people around ${business.city ?? "you"}, and send the leads here.`}
          action={<Link href={`/campaigns/new?business=${id}`} className="btn btn-ai">Create a campaign</Link>} />
      )}

      <div className="card pad">
        <b>What works for {r.industry.label.toLowerCase()}</b>
        <p className="small" style={{ marginTop: 4 }}>
          Goals: {r.objectives.join(", ")}. Track: {r.conversionEvents.join(", ")}.
        </p>
      </div>

      <div className="spread" style={{ marginTop: 8 }}>
        <h3 style={{ fontSize: 16 }}>Draft plans</h3>
        <Link href={`/business/${id}/campaigns/new`} className="btn btn-o sm">+ Draft a plan</Link>
      </div>
      {plans.items.length ? plans.items.map((p) => (
        <div key={p.id} className="card pad">
          <div className="spread" style={{ gap: 8, flexWrap: "wrap" }}>
            <div>
              <b>{p.name}</b> <span className="pill" style={{ marginLeft: 8 }}>{p.campaignId ? "run as a campaign" : "plan"}</span>
              <div className="small muted" style={{ marginTop: 4 }}>{p.objective} · tracking {p.conversionEvent} · ₹{p.budgetInr.toLocaleString("en-IN")} over {p.days} days</div>
            </div>
            {p.campaignId
              ? <Link href={`/campaigns/${p.campaignId}`} className="btn btn-o sm">Open its campaign →</Link>
              : <Link href={`/campaigns/new?business=${id}&plan=${p.id}`} className="btn btn-ai sm">Run as a campaign →</Link>}
          </div>
        </div>
      )) : <p className="small muted">A plan is a goal, what to track and a budget. When you&apos;re ready, run it as a campaign: the studio starts from the plan.</p>}
    </div>
  );
}
