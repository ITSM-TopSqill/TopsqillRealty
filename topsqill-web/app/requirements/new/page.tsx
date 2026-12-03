import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { RequirementForm } from "@/components/RequirementForm";
import { NewBusinessRequirementForm } from "@/components/NewBusinessRequirementForm";
import { SECTORS, REALTY_SECTOR } from "@/lib/sectors";

export const metadata = { title: "Post a requirement" };
export const dynamic = "force-dynamic";

export default async function NewRequirementPage({ searchParams }: { searchParams: Promise<{ sector?: string }> }) {
  const [{ sector }, user] = await Promise.all([searchParams, getUser()]);
  if (!user) redirect(`/signin?next=/requirements/new${sector ? `?sector=${sector}` : ""}`);
  const chosen = SECTORS.find((s) => s.id === sector) ?? null;

  if (!chosen) {
    return (
      <Shell user={user} current="/requirements">
        <h1 style={{ fontSize: 26, marginBottom: 6 }}>Post a requirement</h1>
        <p className="muted small" style={{ marginBottom: 16 }}>What kind of business are you looking for?</p>
        <div className="lgrid">
          {SECTORS.map((s) => (
            <Link key={s.id} href={`/requirements/new?sector=${s.id}`} className="card pad"
              style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", minHeight: 96, fontWeight: 700 }}>
              {s.label}
            </Link>
          ))}
        </div>
      </Shell>
    );
  }

  return (
    <Shell user={user} current="/requirements">
      <Link href="/requirements/new" className="small muted">← Pick a different sector</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>Post a requirement - {chosen.label}</h1>
      {chosen.id === REALTY_SECTOR ? (
        <>
          <p className="muted small" style={{ marginBottom: 16 }}>
            Tell the network what you or your client is looking for. Matching listings are found straight away,
            and dealers with the right property can reach you.
          </p>
          <RequirementForm defaultCity={user.city ?? "Gurgaon"} defaultLocalities={user.localities ?? []} />
        </>
      ) : (
        <>
          <p className="muted small" style={{ marginBottom: 16 }}>
            Post what you're looking for and the sector's own top businesses will be notified directly.
          </p>
          <NewBusinessRequirementForm sector={chosen.id} sectorLabel={chosen.label} />
        </>
      )}
    </Shell>
  );
}
