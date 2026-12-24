import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { RequirementReply } from "@/components/RequirementReply";
import { RenewButton } from "@/components/RenewButton";
import { inr, timeAgo } from "@/lib/format";
import type { PublicBusinessRequirement } from "@/lib/types";

export const metadata = { title: "Requirement" };
export const dynamic = "force-dynamic";

type Requirement = PublicBusinessRequirement & { area?: string | null; private: boolean; mine: boolean; notified?: number; details?: { label: string; value: string }[] };

/** One requirement: the poster sees how many were told; a business can reply. */
export default async function RequirementPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user, token] = await Promise.all([params, getUser(), getToken()]);
  if (!user) redirect(`/signin?next=/requirements/business/${id}`);
  const r = await api<Requirement>(`/v1/business/requirements/${id}`, { token }).catch(() => null);
  if (!r) notFound();

  return (
    <Shell user={user} current="/requirements">
      <Link href="/requirements" className="small muted">← Requirements</Link>
      <article className="card pad" style={{ marginTop: 10 }}>
        <h1 style={{ fontSize: 22 }}>{r.summary}</h1>
        <p className="muted small" style={{ marginTop: 4 }}>
          {[r.area, r.city, r.timeline, r.maxBudgetInr ? `Up to ${inr(r.maxBudgetInr)}` : null, `Posted ${timeAgo(r.createdAt)}`].filter(Boolean).join(" · ")}
        </p>
        {r.details?.length ? (
          <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10, marginTop: 14 }}>
            {r.details.map((d) => <div key={d.label}><dt className="small muted" style={{ fontWeight: 700 }}>{d.label}</dt><dd style={{ margin: "2px 0 0", whiteSpace: "pre-wrap" }}>{d.value}</dd></div>)}
          </dl>
        ) : null}
        <p className="small muted" style={{ marginTop: 10 }}>
          {r.status === "closed" ? "Closed." : r.expired ? "Expired." : r.expiresAt ? `Open until ${new Date(r.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.` : ""}
        </p>
        {r.mine && r.expired && r.status !== "closed" ? <RenewButton path={`/v1/business/requirements/${r.id}`} /> : null}
        {r.note ? <p style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>{r.note}</p> : null}
        {r.private ? <p className="small muted" style={{ marginTop: 10 }}>🔒 Private: only the poster and the businesses told can see this.</p> : null}
        {r.mine ? <p className="small" style={{ marginTop: 10 }}>{r.notified ? `Sent to ${r.notified} ${r.notified === 1 ? "business" : "businesses"}. Replies arrive in your messages.` : "No matching business nearby yet. We'll alert you when one joins."}</p> : null}
      </article>
      {!r.mine && r.status === "active" && !r.expired ? <RequirementReply id={r.id} /> : null}
    </Shell>
  );
}
