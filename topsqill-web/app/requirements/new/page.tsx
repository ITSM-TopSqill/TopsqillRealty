import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { RequirementForm } from "@/components/RequirementForm";
import { RequirementComposer } from "@/components/RequirementComposer";
import { SECTORS, REALTY_SECTOR } from "@/lib/sectors";

export const metadata = { title: "Post a requirement" };
export const dynamic = "force-dynamic";

export default async function NewRequirementPage({ searchParams }: { searchParams: Promise<{ sector?: string }> }) {
  const [{ sector }, user] = await Promise.all([searchParams, getUser()]);
  if (!user) redirect(`/signin?next=/requirements/new${sector ? `?sector=${sector}` : ""}`);
  const chosen = SECTORS.find((s) => s.id === sector) ?? null;

  if (chosen?.id !== REALTY_SECTOR) {
    return (
      <Shell user={user} current="/requirements">
        <h1 style={{ fontSize: 26, marginBottom: 6 }}>Post a requirement</h1>
        <p className="muted small" style={{ marginBottom: 16 }}>Say it in your own words. We pick the kind of business and tell the ones near you.</p>
        <RequirementComposer defaultCity={user.city ?? undefined} />
      </Shell>
    );
  }

  return (
    <Shell user={user} current="/requirements">
      <Link href="/requirements/new" className="small muted">← Something else</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>Post a requirement - {chosen.label}</h1>
      <p className="muted small" style={{ marginBottom: 16 }}>
        Tell the network what you or your client is looking for. Matching listings are found straight away,
        and dealers with the right property can reach you.
      </p>
      <RequirementForm defaultCity={user.city ?? "Gurgaon"} defaultLocalities={user.localities ?? []} />
    </Shell>
  );
}
