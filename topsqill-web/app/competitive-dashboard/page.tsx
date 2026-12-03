import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { CompetitiveGrowthDashboard } from "@/components/CompetitiveGrowthDashboard";

export const metadata = { title: "Competitive Dashboard" };
export const dynamic = "force-dynamic";

export default async function CompetitiveDashboardPage() {
  const user = await getUser();
  if (!user) redirect("/signin?next=/competitive-dashboard");

  return (
    <Shell user={user} current="/my-business">
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>Competitive Growth Intelligence</h1>
      <p className="muted small" style={{ marginBottom: 16, maxWidth: "70ch" }}>
        One screen across everything built here - competitors, ad &amp; creative research, landing-page intelligence, market-gap
        opportunities, differentiation strategies, creative concepts, draft campaigns, monitoring, and research history. Every number is
        read straight from the page that owns it - nothing here is recalculated or invented.
      </p>
      <CompetitiveGrowthDashboard />
    </Shell>
  );
}
