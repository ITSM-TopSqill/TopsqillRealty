import Link from "next/link";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Avatar, TypePill, Empty } from "@/components/ui";
import { MatchesButton } from "@/components/MatchesButton";
import { RequirementActions } from "@/components/RequirementActions";
import { RenewButton } from "@/components/RenewButton";
import { RequirementComposer } from "@/components/RequirementComposer";
import { DeleteButton } from "@/components/DeleteButton";
import { StatusToggle } from "@/components/StatusToggle";
import { HaveAMatch } from "@/components/HaveAMatch";
import { inr, timeAgo } from "@/lib/format";
import { SECTORS, REALTY_SECTOR } from "@/lib/sectors";
import type { Paged, Requirement, PublicBusinessRequirement } from "@/lib/types";

export const metadata = {
  title: "Requirements",
  description: "What buyers are looking for right now, across every industry - real estate included.",
};
export const dynamic = "force-dynamic";

type Need = PublicBusinessRequirement & { area?: string | null; private?: boolean; notified?: number; industryId?: string | null };
const sectorName = (id: string) => SECTORS.find((s) => s.id === id)?.label ?? id;
const homeTitle = (r: Requirement) => `${r.bhk ? `${r.bhk} BHK ` : ""}${r.kind.toLowerCase()} to ${r.purpose === "rent" ? "rent" : "buy"} in ${r.city}`;
const daysLeft = (at?: string | null) => (at ? Math.max(0, Math.ceil((+new Date(at) - Date.now()) / 86_400_000)) : null);
const closes = (at?: string | null) => { const d = daysLeft(at); return d === null ? null : d <= 1 ? "closes today" : `${d} days left`; };
const budget = (r: Need) => (r.maxBudgetInr ? (r.minBudgetInr ? `${inr(r.minBudgetInr)} – ${inr(r.maxBudgetInr)}` : `Up to ${inr(r.maxBudgetInr)}`) : "Budget open");

/** One page for requirements: post one, see those sent to your business, manage your own, browse the open ones. */
export default async function RequirementsPage({ searchParams }: { searchParams: Promise<{ sector?: string; city?: string; bc?: string; rc?: string }> }) {
  const [{ sector, city, bc, rc }, user, token] = await Promise.all([searchParams, getUser(), getToken()]);
  const chosen = SECTORS.find((s) => s.id === sector)?.id;
  const town = city?.trim() ?? "";

  const none = { items: [] as never[], nextCursor: null };
  const query = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
    return q.toString();
  };
  // Property requirements and every other kind live in two places; the page shows them as one list.
  const [needs, homes, forMe, myNeeds, myHomes] = await Promise.all([
    chosen === REALTY_SECTOR ? Promise.resolve(none as Paged<Need>)
      : api<Paged<Need>>(`/v1/business/requirements?${query({ limit: "20", sector: chosen, city: town, cursor: bc })}`).catch(() => none as Paged<Need>),
    chosen && chosen !== REALTY_SECTOR ? Promise.resolve(none as Paged<Requirement>)
      : api<Paged<Requirement>>(`/v1/requirements?${query({ limit: "20", city: town, cursor: rc })}`).catch(() => none as Paged<Requirement>),
    user ? api<{ items: Need[] }>("/v1/business/requirements/for-me", { token }).catch(() => none) : Promise.resolve(none),
    user ? api<{ items: Need[] }>("/v1/business/requirements/mine", { token }).catch(() => none) : Promise.resolve(none),
    user ? api<{ items: Requirement[] }>("/v1/requirements/mine", { token }).catch(() => none) : Promise.resolve(none),
  ]);

  const open = [
    ...(needs.items as Need[]).map((r) => ({ at: r.createdAt, need: r, home: null as Requirement | null })),
    ...(homes.items as Requirement[]).map((r) => ({ at: r.createdAt!, need: null as Need | null, home: r })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const mine = [
    ...(myNeeds.items as Need[]).map((r) => ({ at: r.createdAt, need: r, home: null as Requirement | null })),
    ...(myHomes.items as Requirement[]).map((r) => ({ at: r.createdAt!, need: null as Need | null, home: r })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const more = needs.nextCursor || homes.nextCursor;

  return (
    <Shell user={user} current="/requirements">
      <h1 style={{ fontSize: 26, marginBottom: 14 }}>Requirements</h1>

      {user ? <RequirementComposer defaultCity={user.city ?? undefined} /> : (
        <div className="card pad spread" style={{ gap: 10, flexWrap: "wrap" }}>
          <span>Need something? Say it in your own words and we tell the businesses near you.</span>
          <Link href="/signin?next=/requirements" className="btn btn-ai sm">Sign in to post</Link>
        </div>
      )}

      {forMe.items.length ? (
        <section style={{ marginTop: 22 }}>
          <h2 style={{ fontSize: 19, marginBottom: 10 }}>For your business <span className="small muted">· buyers looking for what you do</span></h2>
          <div className="col">
            {(forMe.items as Need[]).map((r) => (
              <div key={r.id} className="card pad spread" style={{ gap: 10, flexWrap: "wrap", borderLeft: "4px solid var(--vio)" }}>
                <div style={{ minWidth: 0 }}>
                  <b>{r.summary || sectorName(r.sector)}</b>
                  <div className="small muted">{[r.area, r.city, r.timeline, budget(r), timeAgo(r.createdAt)].filter(Boolean).join(" · ")}{r.private ? " · 🔒 private" : ""}</div>
                </div>
                <Link href={`/requirements/business/${r.id}`} className="btn btn-ai sm">I can help →</Link>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {mine.length ? (
        <section className="card pad" style={{ marginTop: 22 }}>
          <h2 style={{ fontSize: 19, marginBottom: 6 }}>Your requirements</h2>
          {mine.map(({ need, home }) => need ? (
            <div key={need.id} className="spread" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", gap: 10, flexWrap: "wrap", opacity: need.status === "closed" || need.expired ? 0.65 : 1 }}>
              <div style={{ minWidth: 0 }}>
                <Link href={`/requirements/business/${need.id}`}><b>{need.summary || sectorName(need.sector)}</b></Link>
                <div className="small muted">
                  {[need.area, need.city, need.status === "closed" ? "closed" : need.expired ? "expired" : !need.industryId || need.notified === undefined ? "active" : need.notified ? `sent to ${need.notified} ${need.notified === 1 ? "business" : "businesses"}` : "no business nearby yet", need.status !== "closed" && !need.expired ? closes(need.expiresAt) : null].filter(Boolean).join(" · ")}
                  {need.private ? " · 🔒 private" : ""}
                </div>
              </div>
              <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {need.expired && need.status !== "closed" ? <RenewButton path={`/v1/business/requirements/${need.id}`} /> : null}
                <Link href={`/requirements/business/${need.id}/edit`} className="btn btn-o sm">✏️ Edit</Link>
                <StatusToggle path={`/v1/business/requirements/${need.id}`} method="PATCH" current={need.status} options={[
                  { value: "closed", label: "Close", confirm: "Close this requirement? It leaves the board. You can reopen it later." },
                  { value: "active", label: "Reopen" },
                ]} />
                <DeleteButton path={`/v1/business/requirements/${need.id}`} what="this requirement" warning="Its wall post goes too." />
              </span>
            </div>
          ) : (
            <div key={home!.id} className="spread" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", gap: 10, flexWrap: "wrap", opacity: home!.status === "closed" ? 0.65 : 1 }}>
              <div style={{ minWidth: 0 }}>
                <b>{homeTitle(home!)}</b>
                <div className="small muted">{home!.localities.join(", ")} · {home!.status === "closed" ? "closed" : home!.expired ? "expired" : `${home!.matchCount} matches · ${closes(home!.expiresAt) ?? "open"}`}</div>
              </div>
              <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {home!.status !== "closed" ? <MatchesButton requirementId={home!.id} /> : null}
                {home!.expired && home!.status !== "closed" ? <RenewButton path={`/v1/requirements/${home!.id}`} /> : null}
                <RequirementActions id={home!.id} closed={home!.status === "closed"} />
              </span>
            </div>
          ))}
        </section>
      ) : null}

      <section style={{ marginTop: 22 }}>
        <h2 style={{ fontSize: 19, marginBottom: 10 }}>Open requirements</h2>
        <form action="/requirements" className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          <select name="sector" defaultValue={chosen ?? ""} aria-label="Type" style={{ width: "auto", minWidth: 220 }}>
            <option value="">All types</option>
            {SECTORS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <input name="city" defaultValue={town} placeholder="City, e.g. Pune" aria-label="City" style={{ flex: "0 1 220px" }} />
          <button className="btn btn-o sm">Filter</button>
          {chosen || town ? <Link href="/requirements" className="small muted" style={{ alignSelf: "center" }}>Clear</Link> : null}
        </form>

        {open.length ? (
          <div className="col">
            {open.map(({ need, home }) => need ? (
              <article key={need.id} className="card pad">
                <div className="spread" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <span className="tag">{sectorName(need.sector)}</span>
                    <div style={{ marginTop: 6 }}><Link href={`/requirements/business/${need.id}`}><b style={{ fontSize: 17 }}>{need.summary || sectorName(need.sector)}</b></Link></div>
                    <div className="small muted">{[need.area, need.city, need.timeline, budget(need), timeAgo(need.createdAt)].filter(Boolean).join(" · ")}</div>
                    {need.note ? <p className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{need.note}</p> : null}
                  </div>
                  <Link href={`/requirements/business/${need.id}`} className="btn btn-o sm">{(myNeeds.items as Need[]).some((m) => m.id === need.id) ? "View" : "View / reply"}</Link>
                </div>
              </article>
            ) : (
              <article key={home!.id} className="card pad">
                <div className="row" style={{ alignItems: "flex-start" }}>
                  <Avatar person={{ id: home!.userId!, name: home!.userName ?? "Buyer", type: home!.userType }} size={44} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <Link href={`/profile/${home!.userId}`} style={{ fontWeight: 800 }}>{home!.userName}</Link>
                      <TypePill type={home!.userType} />
                      <span className="small muted">{timeAgo(home!.createdAt!)}</span>
                    </div>
                    <div style={{ marginTop: 4 }}><b style={{ fontSize: 17 }}>{homeTitle(home!)}</b></div>
                    <div className="small muted">
                      Budget {inr(home!.minPrice, home!.purpose === "rent")} to {inr(home!.maxPrice, home!.purpose === "rent")}
                      {home!.timeline ? ` · moving ${home!.timeline}` : ""}{home!.needsLoan ? " · needs a home loan" : ""}
                    </div>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
                      {home!.localities.map((l) => <span key={l} className="tag">📍 {l}</span>)}
                    </div>
                    <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                      <span className="small muted">{home!.matchCount} matching listings</span>
                      <span className="row" style={{ gap: 6 }}>
                        {user && home!.userId === user.id ? <RequirementActions id={home!.id} /> : <HaveAMatch requirementId={home!.id} signedIn={!!user} />}
                        <MatchesButton requirementId={home!.id} />
                      </span>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <Empty title="No open requirements here" text={chosen || town ? "Try another type or city." : "Post what you're looking for and businesses near you will be told."} />
        )}

        <div className="row" style={{ gap: 8, marginTop: 14 }}>
          {bc || rc ? <Link href={`/requirements?${query({ sector: chosen, city: town })}`} className="btn btn-o sm">← Newest</Link> : null}
          {more ? <Link href={`/requirements?${query({ sector: chosen, city: town, bc: needs.nextCursor ?? undefined, rc: homes.nextCursor ?? undefined })}`} className="btn btn-o sm">Older →</Link> : null}
        </div>
      </section>
    </Shell>
  );
}
