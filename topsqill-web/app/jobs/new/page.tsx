import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Empty } from "@/components/ui";
import { JobForm } from "@/components/JobForm";
import { isSeller, isRealEstateSeller } from "@/lib/roles";

export const metadata = { title: "Post a job" };
export const dynamic = "force-dynamic";

/** Only sellers post jobs, each under one of their own businesses (dealers/builders may also post under their own name). */
export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ business?: string }> }) {
  const [{ business }, user, token] = await Promise.all([searchParams, getUser(), getToken()]);
  if (!user) redirect(`/signin?next=/jobs/new${business ? `?business=${business}` : ""}`);
  if (!isSeller(user)) redirect("/jobs");
  const { items } = await api<{ items: { id: string; name: string }[] }>("/v1/business", { token }).catch(() => ({ items: [] as { id: string; name: string }[] }));
  const required = !isRealEstateSeller(user) && !user.isAdmin;

  return (
    <Shell user={user} current="/jobs">
      <h1 style={{ fontSize: 26, marginBottom: 6 }}>Post a job</h1>
      <p className="muted small" style={{ marginBottom: 16 }}>
        Say who you need in one line and AI writes the full post. Check it, change anything, then publish.
      </p>
      {required && !items.length ? (
        <Empty title="Create your business first" text="Every job is posted under one of your businesses, so applicants know who's hiring."
          action={<Link href="/business/new" className="btn btn-ai">Create a business</Link>} />
      ) : (
        <JobForm defaultCity={user.city ?? "Gurgaon"} defaultCompany={user.agency ?? user.name}
          businesses={items.map((b) => ({ id: b.id, name: b.name }))} defaultBusinessId={business} businessRequired={required} />
      )}
    </Shell>
  );
}
