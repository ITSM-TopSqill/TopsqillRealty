import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { BrochureView, type BrochureData } from "@/components/BrochureView";
import { PrintButton } from "@/components/PrintButton";
import { imageUrl } from "@/lib/format";
import type { Media, PublicBusinessListing } from "@/lib/types";

export const dynamic = "force-dynamic";

type Business = {
  id: string; name: string; city: string | null; address: string | null; website: string | null; foundedYear: number | null;
  media: Media[]; cover: Media | null; isOwner: boolean; brochure: BrochureData | null;
  recommendations: { industry: { label: string } };
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await api<Business>(`/v1/business/${id}`).catch(() => null);
  if (!b?.brochure) return { title: "Brochure" };
  const title = `${b.name} - ${b.brochure.headline}`;
  const description = b.brochure.tagline || b.brochure.about.slice(0, 160);
  const image = imageUrl(b.cover, "large");
  return { title, description, openGraph: { title, description, images: image ? [image] : [] } };
}

/** A business's brochure as its own landing page: shareable, and prints as a PDF. */
export default async function BrochurePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ print?: string }> }) {
  const [{ id }, sp, user, token] = await Promise.all([params, searchParams, getUser(), getToken()]);
  const biz = await api<Business>(`/v1/business/${id}`, { token }).catch(() => null);
  if (!biz?.brochure) notFound();
  const listings = await api<{ items: PublicBusinessListing[] }>(`/v1/business/public-listings?businessId=${id}&limit=24`).catch(() => ({ items: [] as PublicBusinessListing[] }));

  return (
    <Shell user={user} current="/listings">
      <div className="spread no-print" style={{ marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
        <Link href={`/business/${id}`} className="small muted">← {biz.name}</Link>
        <div className="bro-tools">
          {biz.isOwner && !biz.brochure.published ? <span className="pill">Draft: only you can see this</span> : null}
          {biz.isOwner ? <Link href={`/my-business/${id}?tab=brochure`} className="btn btn-o sm">Edit brochure</Link> : null}
          <PrintButton auto={sp.print === "1"} />
        </div>
      </div>
      <BrochureView b={biz.brochure} enquireHref={`/business/${id}#enquire`}
        biz={{ id, name: biz.name, industryLabel: biz.recommendations.industry.label, city: biz.city, address: biz.address, website: biz.website, foundedYear: biz.foundedYear, media: biz.media }}
        listings={listings.items.map((l) => ({ id: l.id, name: l.name, summary: l.summary, cover: l.cover }))} />
    </Shell>
  );
}
