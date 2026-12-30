import Link from "next/link";
import { api } from "@/lib/api";
import { getToken } from "@/lib/session";

type Overview = {
  activeMembers: number; demoMembers: number; newThisWeek: number; pendingApprovals: number; openReports: number;
  activeListings: number; demoListings: number; postsToday: number; mediaProcessing: number;
  signups: { day: string; count: number }[];
};

export default async function AdminOverview() {
  const token = await getToken();
  const data = await api<Overview>("/v1/admin/overview", { token });
  const peak = Math.max(1, ...data.signups.map((s) => s.count));

  // Colour is kept for what needs attention: waiting work is marked only when there is some.
  const cards: [string, number, string, string][] = [
    ["Active members", data.activeMembers, "/admin/members", ""],
    ["New this week", data.newThisWeek, "/admin/members", ""],
    ["Pending approvals", data.pendingApprovals, "/admin/approvals", data.pendingApprovals ? "warn" : ""],
    ["Open reports", data.openReports, "/admin/moderation", data.openReports ? "alert" : ""],
    ["Active listings", data.activeListings, "/listings", ""],
    ["Posts today", data.postsToday, "/", ""],
  ];

  return (
    <>
      <h1>Overview</h1>
      <p className="muted small adm-sub">How Topsqill.ai is doing right now.</p>

      <div className="adm-stats">
        {cards.map(([label, value, href, tone]) => (
          <Link key={label} href={href} className={`card adm-stat ${tone}`}>
            <span>{label}</span>
            <b>{value.toLocaleString("en-IN")}</b>
          </Link>
        ))}
      </div>

      <div className="card pad">
        <div className="spread" style={{ marginBottom: 14 }}>
          <h2 style={{ fontSize: 17 }}>Signups, last 14 days</h2>
          <span className="muted small">{data.signups.reduce((n, x) => n + x.count, 0).toLocaleString("en-IN")} in total</span>
        </div>
        <div className="adm-bars">
          {data.signups.map((x) => (
            <div key={x.day} title={`${x.day}: ${x.count}`}>
              <small>{x.count || ""}</small>
              <i className={x.count ? "" : "none"} style={x.count ? { height: Math.max(4, (x.count / peak) * 110) } : undefined} />
              <span>{x.day.slice(8)}</span>
            </div>
          ))}
        </div>
      </div>

      {data.mediaProcessing ? (
        <p className="small muted" style={{ marginTop: 14 }}>{data.mediaProcessing} media files are still being processed.</p>
      ) : null}
      {data.demoMembers || data.demoListings ? (
        <p className="small muted" style={{ marginTop: 6 }}>
          Not counted above: {data.demoMembers.toLocaleString("en-IN")} demo member{data.demoMembers === 1 ? "" : "s"} and {data.demoListings.toLocaleString("en-IN")} demo listing{data.demoListings === 1 ? "" : "s"}, created by the seed script for testing.
        </p>
      ) : null}
    </>
  );
}
