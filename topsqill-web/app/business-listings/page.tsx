import { redirect } from "next/navigation";

/** Folded into the unified /listings feed (Category filter) - old links still work. */
export default async function BusinessListingsRedirect({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const query = new URLSearchParams({ category: sp.sector || "business" });
  redirect(`/listings?${query}`);
}
