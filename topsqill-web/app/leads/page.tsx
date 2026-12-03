import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getToken } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Leads moved into My Business. Old links - especially `/leads?lead=<id>` in alert emails and
 * notifications already sent - still land on the right board: the business's own, or the real estate group.
 */
export default async function LeadsRedirect({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const [{ lead }, token] = await Promise.all([searchParams, getToken()]);
  if (!lead) redirect("/my-business");
  const where = await api<{ id: string; businessId: string | null }>(`/v1/leads/${encodeURIComponent(lead)}/locate`, { token }).catch(() => null);
  if (where?.businessId) redirect(`/my-business/${where.businessId}?tab=leads&lead=${encodeURIComponent(lead)}`);
  redirect(`/my-business/real-estate?lead=${encodeURIComponent(lead)}`);
}
