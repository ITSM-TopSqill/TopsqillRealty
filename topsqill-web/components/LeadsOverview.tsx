import Link from "next/link";
import { api } from "@/lib/api";
import { inr, type LeadKind } from "@/lib/format";
import { Empty } from "@/components/ui";
import { LeadBoard } from "@/components/LeadBoard";
import type { Lead } from "@/lib/types";

type Stats = {
  last7Days: number; qualified: number; booked: number; averageScore: number; total: number; bySource: { source: string; n: number }[];
  response?: { medianMinutes: number | null; withinHourPct: number | null; waiting: number };
  cost?: { spendInr: number; perLead: number | null; perQualifiedLead: number | null; campaignLeads: number };
};

/**
 * The lead stats and CRM board for one scope: a business id, or "realestate" for the owner's leads
 * that belong to no business. The same tiles and board the old Leads page had, just filtered.
 */
export async function LeadsOverview({ token, scope, kind, openLeadId, emptyText, emptyAction }: {
  token: string | null | undefined; scope: string; kind: LeadKind; openLeadId?: string;
  emptyText: string; emptyAction?: React.ReactNode;
}) {
  const q = `business=${encodeURIComponent(scope)}`;
  const [board, stats] = await Promise.all([
    api<{ columns: Record<string, Lead[]>; total: number }>(`/v1/leads?${q}`, { token }).catch(() => ({ columns: {}, total: 0 })),
    api<Stats>(`/v1/leads/stats?${q}`, { token }).catch(() => null),
  ]);
  const won = kind === "business" ? "Converted" : "Booked";

  return (
    <>
      {stats ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12, marginBottom: 16 }}>
          {[
            ["Leads this week", stats.last7Days, "var(--brand)"],
            ["Qualified", stats.qualified, "linear-gradient(115deg,#E5484D,#E08A00)"],
            [won, stats.booked, "linear-gradient(115deg,#2E9E90,#2F7FE6)"],
            ["Average score", stats.averageScore, "linear-gradient(115deg,#8B4FEA,#E5487A)"],
          ].map(([label, value, bg]) => (
            <div key={String(label)} className="card pad" style={{ background: bg as string, color: "#fff", border: 0 }}>
              <div className="small" style={{ fontWeight: 700, opacity: .92 }}>{label as string}</div>
              <div style={{ font: '800 28px/1 "Bricolage Grotesque", system-ui, sans-serif', marginTop: 6 }}>{value as number}</div>
            </div>
          ))}
          <div className="card pad" title="From a lead arriving to your team's first call, message, note or stage change (last 90 days)">
            <div className="small muted" style={{ fontWeight: 700 }}>First response</div>
            <div style={{ font: '800 28px/1 "Bricolage Grotesque", system-ui, sans-serif', marginTop: 6 }}>{minutes(stats.response?.medianMinutes)}</div>
            <div className="small muted" style={{ marginTop: 4 }}>
              {stats.response?.withinHourPct != null ? `${stats.response.withinHourPct}% within an hour` : "median"}{stats.response?.waiting ? ` · ${stats.response.waiting} waiting` : ""}
            </div>
          </div>
          {kind === "realestate" ? (
            <div className="card pad" title="What your campaigns spent, divided by the leads they brought">
              <div className="small muted" style={{ fontWeight: 700 }}>Cost per lead</div>
              <div style={{ font: '800 28px/1 "Bricolage Grotesque", system-ui, sans-serif', marginTop: 6 }}>{stats.cost?.perLead != null ? inr(stats.cost.perLead) : "—"}</div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {stats.cost?.campaignLeads ? `${inr(stats.cost.spendInr)} for ${stats.cost.campaignLeads} campaign lead${stats.cost.campaignLeads === 1 ? "" : "s"}${stats.cost.perQualifiedLead != null ? ` · ${inr(stats.cost.perQualifiedLead)} per qualified` : ""}` : "No campaign spend yet"}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {board.total
        ? <LeadBoard columns={board.columns} openLeadId={openLeadId} kind={kind} />
        : <Empty title="No leads yet" text={emptyText} action={emptyAction ?? <Link href="/my-business" className="btn btn-o">Back to My Business</Link>} />}
    </>
  );
}

/** "12 min", "3 h 5 min", "2 days". */
function minutes(m?: number | null) {
  if (m == null) return "—";
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? "" : "s"}`;
}
