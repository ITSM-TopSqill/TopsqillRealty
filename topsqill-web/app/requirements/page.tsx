import Link from "next/link";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Avatar, TypePill, Empty } from "@/components/ui";
import { MatchesButton } from "@/components/MatchesButton";
import { RequirementActions } from "@/components/RequirementActions";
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

export default async function RequirementsPage({ searchParams }: { searchParams: Promise<{ sector?: string; city?: string }> }) {
  const [{ sector, city }, user, token] = await Promise.all([searchParams, getUser(), getToken()]);
  const chosen = SECTORS.find((s) => s.id === sector) ?? null;
  const realty = chosen?.id === REALTY_SECTOR;

  if (!chosen) {
    return (
      <Shell user={user} current="/requirements">
        <div className="spread" style={{ marginBottom: 16 }}>
          <div>
            <h1 style={{ fontSize: 26 }}>Requirements - browse by industry</h1>
            <p className="muted small">{SECTORS.length} industries</p>
          </div>
          <Link href="/requirements/new" className="btn btn-ai">+ Post a requirement</Link>
        </div>
        <div className="lgrid">
          {SECTORS.map((s) => (
            <Link key={s.id} href={`/requirements?sector=${s.id}`} className="card pad"
              style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", minHeight: 96, fontWeight: 700 }}>
              {s.label}
            </Link>
          ))}
        </div>
      </Shell>
    );
  }

  if (realty) {
    const list = await api<Paged<Requirement>>(`/v1/requirements?limit=30${city ? `&city=${encodeURIComponent(city)}` : ""}`)
      .catch(() => ({ items: [], nextCursor: null }));
    const mine = user
      ? await api<{ items: Requirement[] }>("/v1/requirements/mine", { token }).catch(() => ({ items: [] as Requirement[] }))
      : { items: [] as Requirement[] };
    const cities = ["Gurgaon", "Noida", "Delhi", "Mumbai", "Pune", "Bengaluru", "Hyderabad"];
    const link = (patch: Record<string, string | undefined>) => {
      const next = new URLSearchParams({ sector: REALTY_SECTOR, ...(city ? { city } : {}), ...patch } as Record<string, string>);
      for (const [k, v] of Object.entries(patch)) if (v === undefined) next.delete(k);
      return `/requirements?${next}`;
    };

    return (
      <Shell user={user} current="/requirements">
        <Link href="/requirements" className="small muted">← All sectors</Link>
        <div className="card pad" style={{ background: "linear-gradient(115deg,#2E9E90,#4A86D4)", color: "#fff", border: 0, margin: "10px 0 16px" }}>
          <h1 style={{ fontSize: 26 }}>Real Estate requirements</h1>
          <p style={{ maxWidth: "62ch", margin: "8px 0 14px", opacity: .95 }}>
            Buyers and tenants post what they want. Topsqill.ai matches every requirement against verified listings,
            so dealers can reply with something that actually fits.
          </p>
          <Link href="/requirements/new?sector=realty" className="btn" style={{ background: "#fff", color: "#1F1D33" }}>+ Post a requirement</Link>
        </div>

        {mine.items.length ? (
          <section className="card pad" style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>Your requirements</h2>
            <div className="col" style={{ gap: 0 }}>
              {mine.items.map((r) => (
                <div key={r.id} className="spread" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", gap: 10, flexWrap: "wrap", opacity: r.status === "closed" ? 0.65 : 1 }}>
                  <div style={{ minWidth: 0 }}>
                    <b>{r.bhk ? `${r.bhk} BHK ` : ""}{r.kind.toLowerCase()} to {r.purpose === "rent" ? "rent" : "buy"} in {r.city}</b>
                    <div className="small muted">
                      {r.localities.join(", ")} · {inr(r.minPrice, r.purpose === "rent")} to {inr(r.maxPrice, r.purpose === "rent")}
                      {r.status === "closed" ? " · closed" : ` · ${r.matchCount} matches`}
                    </div>
                  </div>
                  <RequirementActions id={r.id} closed={r.status === "closed"} />
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <div className="row" style={{ flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
          <Link href={link({ city: undefined })} className={`chip ${!city ? "on" : ""}`}>All cities</Link>
          {cities.map((c) => (
            <Link key={c} href={link({ city: c })} className={`chip ${city === c ? "on" : ""}`}>{c}</Link>
          ))}
        </div>

        {list.items.length ? (
          <div className="col">
            {list.items.map((r) => (
              <article key={r.id} className="card pad">
                <div className="row" style={{ alignItems: "flex-start" }}>
                  <Avatar person={{ id: r.userId!, name: r.userName ?? "Buyer", type: r.userType }} size={44} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <Link href={`/profile/${r.userId}`} style={{ fontWeight: 800 }}>{r.userName}</Link>
                      <TypePill type={r.userType} />
                      <span className="small muted">{timeAgo(r.createdAt)}</span>
                    </div>
                    <div className="small muted">{r.userHeadline}</div>
                  </div>
                </div>

                <div style={{ marginTop: 12, padding: 14, borderRadius: 14, background: "var(--soft)" }}>
                  <b style={{ fontSize: 17 }}>
                    {r.bhk ? `${r.bhk} BHK ` : ""}{r.kind.toLowerCase()} to {r.purpose === "rent" ? "rent" : "buy"} in {r.city}
                  </b>
                  <div className="muted small" style={{ marginTop: 2 }}>
                    Budget {inr(r.minPrice, r.purpose === "rent")} to {inr(r.maxPrice, r.purpose === "rent")}
                    {r.timeline ? ` · moving ${r.timeline}` : ""}
                    {r.needsLoan ? " · needs a home loan" : ""}
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: "wrap", margin: "10px 0" }}>
                    {r.localities.map((l) => <span key={l} className="tag">📍 {l}</span>)}
                  </div>
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                    <span className="small muted">{r.matchCount} matching listings</span>
                    <span className="row" style={{ gap: 6 }}>
                      {user && r.userId === user.id ? <RequirementActions id={r.id} /> : <HaveAMatch requirementId={r.id} signedIn={!!user} />}
                      <MatchesButton requirementId={r.id} />
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <Empty title="No open requirements here yet" text="Post what you are looking for and dealers will reply with matching listings."
            action={<Link href="/requirements/new?sector=realty" className="btn btn-ai">Post a requirement</Link>} />
        )}
      </Shell>
    );
  }

  // Any other sector: a generic business requirement board - no listing-matching engine, the sector's
  // businesses of the needed type nearby were told when each requirement was posted.
  const list = await api<Paged<PublicBusinessRequirement>>(`/v1/business/requirements?sector=${chosen.id}&limit=30`)
    .catch(() => ({ items: [], nextCursor: null }));
  const mine = user
    ? await api<{ items: PublicBusinessRequirement[] }>("/v1/business/requirements/mine", { token }).catch(() => ({ items: [] as PublicBusinessRequirement[] }))
    : { items: [] as PublicBusinessRequirement[] };
  const mineInSector = mine.items.filter((r) => r.sector === chosen.id);

  return (
    <Shell user={user} current="/requirements">
      <Link href="/requirements" className="small muted">← All sectors</Link>
      <div className="spread" style={{ margin: "10px 0 16px" }}>
        <div>
          <h1 style={{ fontSize: 26 }}>{chosen.label} requirements</h1>
          <p className="muted small">{list.items.length}{list.nextCursor ? "+" : ""} open</p>
        </div>
        <Link href={`/requirements/new?sector=${chosen.id}`} className="btn btn-ai">+ Post a requirement</Link>
      </div>

      {mineInSector.length ? (
        <section className="card pad" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 18, marginBottom: 8 }}>Your requirements</h2>
          <div className="col" style={{ gap: 0 }}>
            {mineInSector.map((r) => (
              <div key={r.id} className="spread" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", gap: 10, flexWrap: "wrap" }}>
                <div style={{ opacity: r.status === "closed" ? 0.65 : 1 }}>
                  <Link href={`/requirements/business/${r.id}`}><b>{r.summary || chosen.label}</b></Link>
                  <div className="small muted">{r.city ? `${r.city} · ` : ""}{r.status === "closed" ? "closed" : "active"}</div>
                </div>
                <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <Link href={`/requirements/business/${r.id}/edit`} className="btn btn-o sm">✏️ Edit</Link>
                  <StatusToggle path={`/v1/business/requirements/${r.id}`} method="PATCH" current={r.status} options={[
                    { value: "closed", label: "Close", confirm: "Close this requirement? It leaves the board. You can reopen it later." },
                    { value: "active", label: "Reopen" },
                  ]} />
                  <DeleteButton path={`/v1/business/requirements/${r.id}`} what="this requirement" warning="Its wall post goes too." />
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {list.items.length ? (
        <div className="col">
          {list.items.map((r) => {
            const budget = r.maxBudgetInr ? (r.minBudgetInr ? `${inr(r.minBudgetInr)} – ${inr(r.maxBudgetInr)}` : `Up to ${inr(r.maxBudgetInr)}`) : "Budget open";
            return (
              <article key={r.id} className="card pad">
                <div style={{ padding: 14, borderRadius: 14, background: "var(--soft)" }}>
                  <b style={{ fontSize: 17 }}>{r.summary || chosen.label}</b>
                  <div className="muted small" style={{ marginTop: 2 }}>
                    {budget}{r.city ? ` · ${r.city}` : ""}{r.timeline ? ` · ${r.timeline}` : ""}
                  </div>
                  {r.note ? <p className="small" style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>{r.note}</p> : null}
                  <div className="spread" style={{ marginTop: 8, gap: 8 }}>
                    <span className="small muted">Posted {timeAgo(r.createdAt)}</span>
                    <Link href={`/requirements/business/${r.id}`} className="btn btn-o sm">View / reply</Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Empty title="No open requirements here yet" text="Post what you're looking for - businesses of that type near you will be told."
          action={<Link href={`/requirements/new?sector=${chosen.id}`} className="btn btn-ai">Post a requirement</Link>} />
      )}
    </Shell>
  );
}
