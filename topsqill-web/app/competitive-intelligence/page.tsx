import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { CompetitiveGrowthDashboard } from "@/components/CompetitiveGrowthDashboard";
import { marketTab } from "@/lib/market-tabs";

export const metadata = { title: "Market Intelligence" };
export const dynamic = "force-dynamic";

/**
 * One place for competitive and market intelligence. It used to be three pages; /competitive-dashboard
 * and /market-strategy now redirect here, to the matching tab (?tab=).
 */
export default async function MarketIntelligencePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await getUser();
  const tab = marketTab((await searchParams).tab);
  if (!user) redirect(`/signin?next=${encodeURIComponent(`/competitive-intelligence?tab=${tab}`)}`);

  return (
    <Shell user={user} current="/my-business">
      <Link href="/campaigns" className="back">← Campaigns</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>Market Intelligence</h1>
      <p className="muted small" style={{ marginBottom: 16, maxWidth: "72ch" }}>
        Watch your competitors and their ads, find the gaps in your market, and turn them into strategies and ad ideas. Rivals&apos; spend and
        results are never shown, because they aren&apos;t public. Every opportunity and strategy is reviewed one at a time; nothing here
        launches a campaign on its own.
      </p>
      <CompetitiveGrowthDashboard key={tab} initialTab={tab} />
    </Shell>
  );
}
