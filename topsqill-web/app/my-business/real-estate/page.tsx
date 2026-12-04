import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Real estate is a business like any other now: this old address (and its ?lead= links from
 * emails and alerts) opens the member's real estate business, on its Leads tab.
 */
export default async function RealEstateRedirect({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const [user, token, params] = await Promise.all([getUser(), getToken(), searchParams]);
  if (!user) redirect("/signin?next=/my-business/real-estate");
  const { items } = await api<{ items: { id: string; industryId: string }[] }>("/v1/business", { token }).catch(() => ({ items: [] as { id: string; industryId: string }[] }));
  // Oldest first, the same one new property listings go to.
  const re = [...items].reverse().find((b) => b.industryId.startsWith("real_estate_"));
  if (!re) redirect("/my-business");
  redirect(`/my-business/${re.id}?tab=leads${params.lead ? `&lead=${encodeURIComponent(params.lead)}` : ""}`);
}
