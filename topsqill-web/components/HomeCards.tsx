import Link from "next/link";
import { Avatar } from "@/components/ui";
import { ConnectButton } from "@/components/ConnectButton";
import { inr, timeAgo, compact } from "@/lib/format";
import type { Media } from "@/lib/types";

export type ForYou = {
  seller: boolean;
  enquiries: { total: number; items: { id: string; name: string; createdAt: string; about: string | null }[] };
  jobs: HomeJob[];
  buyers: HomeBuyer[];
  topListings: { id: string; name: string; href: string; views: number; enquiries: number }[];
  people: { id: string; name: string; type: string; headline: string | null; city: string | null; local: boolean; avatar: Media | null }[];
};
export type HomeJob = { id: string; title: string; company: string; city: string; locality?: string | null; createdAt: string; reason?: "match" | "city" | "other" };
export type HomeBuyer = { id: string; title: string; href: string; city: string | null; min: number | null; max: number | null; rent?: boolean; sells?: boolean; createdAt: string };

const Heading = ({ children }: { children: React.ReactNode }) => <h3 style={{ fontSize: 16, marginBottom: 10 }}>{children}</h3>;
const row = (i: number) => ({ display: "block", padding: "8px 0", borderTop: i ? "1px solid var(--line)" : 0, textDecoration: "none", color: "inherit" });

export function EnquiriesCard({ enquiries }: { enquiries: ForYou["enquiries"] }) {
  return (
    <div className="card pad">
      <Heading>📩 New enquiries{enquiries.total ? ` (${enquiries.total})` : ""}</Heading>
      {enquiries.items.length ? enquiries.items.map((e, i) => (
        <div key={e.id} className="spread" style={{ padding: "8px 0", borderTop: i ? "1px solid var(--line)" : 0, gap: 8 }}>
          <div>
            <b className="small">{e.name}</b>
            <div className="small muted">{[e.about, timeAgo(e.createdAt)].filter(Boolean).join(" · ")}</div>
          </div>
          <Link href={`/leads?lead=${e.id}`} className="btn btn-p sm">Reply</Link>
        </div>
      )) : <p className="small muted">No new enquiries. When someone asks about your listings, it shows here.</p>}
    </div>
  );
}

export function JobsCard({ jobs }: { jobs: HomeJob[] }) {
  return (
    <div className="card pad">
      <Heading>💼 Jobs for you</Heading>
      {jobs.length ? jobs.map((j, i) => (
        <Link key={j.id} href={`/jobs/${j.id}`} style={row(i)}>
          <b className="small">{j.title}</b>
          <div className="small muted">{j.company} · {j.locality ? `${j.locality}, ` : ""}{j.city} · {timeAgo(j.createdAt)}</div>
          {j.reason === "match" ? <div className="small" style={{ color: "var(--vio)", fontWeight: 700 }}>Matches your profile</div> : null}
          {j.reason === "other" ? <div className="small muted">Outside your city</div> : null}
        </Link>
      )) : <p className="small muted">No open jobs for you right now.</p>}
      <Link href="/jobs" className="btn btn-g sm" style={{ marginTop: 8 }}>See all jobs</Link>
    </div>
  );
}

function budget(b: HomeBuyer) {
  if (b.max) return b.min ? `${inr(b.min, b.rent)} to ${inr(b.max, b.rent)}` : `Up to ${inr(b.max, b.rent)}`;
  return b.min ? `From ${inr(b.min, b.rent)}` : "Budget open";
}

export function BuyersCard({ buyers }: { buyers: HomeBuyer[] }) {
  return (
    <div className="card pad">
      <Heading>Buyers looking now</Heading>
      {buyers.length ? buyers.map((b, i) => (
        <Link key={b.id} href={b.href} style={row(i)}>
          <b className="small">{b.title}</b>
          <div className="small muted">{[budget(b), b.city, timeAgo(b.createdAt)].filter(Boolean).join(" · ")}</div>
          {b.sells ? <div className="small" style={{ color: "var(--vio)", fontWeight: 700 }}>Matches what you sell</div> : null}
        </Link>
      )) : <p className="small muted">No open requirements yet.</p>}
      <Link href="/requirements" className="btn btn-g sm" style={{ marginTop: 10 }}>See all requirements</Link>
    </div>
  );
}

export function TopListingsCard({ listings }: { listings: ForYou["topListings"] }) {
  return (
    <div className="card pad">
      <Heading>📈 Your top listings</Heading>
      {listings.map((l, i) => (
        <Link key={l.id} href={l.href} style={row(i)}>
          <b className="small">{l.name}</b>
          <div className="small muted">{compact(l.views)} view{l.views === 1 ? "" : "s"} · {l.enquiries} enquir{l.enquiries === 1 ? "y" : "ies"} this week</div>
        </Link>
      ))}
    </div>
  );
}

export function PeopleCard({ people }: { people: ForYou["people"] }) {
  return (
    <div className="card pad">
      <Heading>🤝 People to connect with</Heading>
      {people.map((p, i) => (
        <div key={p.id} className="row" style={{ padding: "8px 0", borderTop: i ? "1px solid var(--line)" : 0, gap: 10, alignItems: "flex-start" }}>
          <Avatar person={p} media={p.avatar} size={38} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Link href={`/profile/${p.id}`} style={{ textDecoration: "none", color: "inherit" }}><b className="small">{p.name}</b></Link>
            <div className="small muted">{p.headline ?? p.city ?? ""}</div>
            <div style={{ marginTop: 6 }}><ConnectButton peerId={p.id} relation="none" signedIn compact /></div>
          </div>
        </div>
      ))}
    </div>
  );
}
