import { redirect } from "next/navigation";

/** Now the Gaps & strategy tab of Market Intelligence. */
export default async function MarketStrategyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const rest = new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "tab" && v != null) as [string, string][]);
  redirect(`/competitive-intelligence?tab=strategy${rest.size ? `&${rest}` : ""}`);
}
