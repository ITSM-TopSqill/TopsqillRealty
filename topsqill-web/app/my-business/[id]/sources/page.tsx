import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { api, PUBLIC_API_URL } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { LeadSources, type Source } from "@/components/LeadSources";

export const metadata = { title: "Lead sources & API" };
export const dynamic = "force-dynamic";

/** One business's lead sources: portals, tools, website and ad forms, each with its own key. */
export default async function BusinessLeadSourcesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, token] = await Promise.all([getUser(), getToken()]);
  if (!user) redirect(`/signin?next=/my-business/${id}/sources`);
  const business = await api<{ id: string; name: string }>(`/v1/business/${id}`, { token }).catch(() => null);
  if (!business) notFound();
  const { items } = await api<{ items: Source[] }>(`/v1/lead-sources?business=${encodeURIComponent(id)}`, { token }).catch(() => ({ items: [] as Source[] }));

  return (
    <Shell user={user} current="/my-business">
      <Link href={`/my-business/${id}?tab=leads`} className="small muted">← {business.name} leads</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>🔌 Lead sources &amp; API</h1>
      <p className="muted small" style={{ marginBottom: 16, maxWidth: "72ch" }}>
        Let portals and tools send their leads straight into {business.name}&apos;s CRM: 99acres, MagicBricks, Housing.com, Zbrick, SquareYards,
        channel partners, your website, ad forms or call tracking. Add a source, then send them its API details; every lead they send
        lands on this business&apos;s lead board within seconds.
      </p>
      <LeadSources initial={items} apiBase={PUBLIC_API_URL} businessId={id} businessName={business.name} />
    </Shell>
  );
}
