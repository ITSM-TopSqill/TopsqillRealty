import { redirect } from "next/navigation";

/** Folded into the unified /listings page (toggle: Real estate / Business listings) - old links still work. */
export default async function BusinessListingsRedirect({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const query = new URLSearchParams({ type: "business" });
  if (sp.sector) query.set("sector", sp.sector);
  if (sp.q) query.set("q", sp.q);
  redirect(`/listings?${query}`);
}
