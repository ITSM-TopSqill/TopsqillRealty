import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { LeadsOverview } from "@/components/LeadsOverview";
import { isSeller } from "@/lib/roles";

export const metadata = { title: "Real estate leads" };
export const dynamic = "force-dynamic";

/** The old Leads page, unchanged in what it does: every lead that isn't attached to one of the member's businesses. */
export default async function RealEstateLeadsPage({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const [user, token, params] = await Promise.all([getUser(), getToken(), searchParams]);
  if (!user) redirect("/signin?next=/my-business/real-estate");
  if (!isSeller(user)) redirect("/");

  return (
    <Shell user={user} current="/my-business">
      <Link href="/my-business" className="small muted">← My Business</Link>
      <div className="spread" style={{ margin: "6px 0 16px", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 26 }}>Real estate</h1>
          <p className="muted small">Enquiries from ads, portals, WhatsApp and Topsqill.ai for your properties.</p>
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Link href="/my-business/real-estate/sources" className="btn btn-o">Connect sources</Link>
          <Link href="/customer-intelligence" className="btn btn-o">🎯 Customer Intelligence</Link>
          <Link href="/campaigns" className="btn btn-ai">Campaigns</Link>
        </div>
      </div>
      <LeadsOverview token={token} scope="realestate" kind="realestate" openLeadId={params.lead}
        emptyText="Connect a lead source, or run a campaign, and new enquiries will appear here automatically."
        emptyAction={<Link href="/my-business/real-estate/sources" className="btn btn-ai">Connect a source</Link>} />
    </Shell>
  );
}
