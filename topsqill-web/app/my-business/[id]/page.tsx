import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { BusinessListingsPanel } from "@/components/BusinessListingsPanel";
import { LeadsOverview } from "@/components/LeadsOverview";
import { StatusToggle } from "@/components/StatusToggle";
import { DeleteButton } from "@/components/DeleteButton";
import { imageUrl, inr, timeAgo, stageLabel, LEAD_STAGES } from "@/lib/format";
import { isSeller } from "@/lib/roles";
import type { Media, Job, Paged, PublicBusinessRequirement } from "@/lib/types";

export const dynamic = "force-dynamic";

type Business = {
  id: string; name: string; status: string; isOwner: boolean; description: string | null; products: string | null;
  city: string | null; address: string | null; website: string | null; cover: Media | null;
  recommendations: { industry: { label: string; sector: string } };
};
type Summary = { listings: Record<string, number>; leads: Record<string, number>; openJobs: number; openRequirementsInSector: number };

const TABS = [
  ["overview", "Overview"], ["listings", "Listings"], ["leads", "Leads"], ["requirements", "Buyer requirements"], ["jobs", "Jobs"], ["analytics", "Analytics"],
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

      {tab === "listings" ? <BusinessListingsPanel businessId={id} /> : null}

      {tab === "leads" ? (
        <LeadsOverview token={token} scope={id} kind="business" openLeadId={sp.lead}
          emptyText="When a buyer sends an enquiry from your business page or one of its listings, it lands here - only on this business's board."
          emptyAction={<Link href={`/business/${id}`} className="btn btn-o">View your public page</Link>} />
      ) : null}

      {tab === "requirements" ? <RequirementsTab sector={business.recommendations.industry.sector} label={business.recommendations.industry.label} /> : null}
      {tab === "jobs" ? <JobsTab id={id} token={token} /> : null}

      {tab === "analytics" ? (
        <div className="col" style={{ gap: 12 }}>
          <div className="card pad">
            <h2 style={{ fontSize: 18, marginBottom: 10 }}>Leads by stage</h2>
            {totalLeads ? (
              <div className="col" style={{ gap: 8 }}>
                {LEAD_STAGES.business.map((s) => {
                  const n = summary?.leads?.[s] ?? 0;
                  return (
                    <div key={s} className="row" style={{ gap: 10 }}>
                      <span className="small" style={{ width: 96, fontWeight: 700 }}>{stageLabel(s, "business")}</span>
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
