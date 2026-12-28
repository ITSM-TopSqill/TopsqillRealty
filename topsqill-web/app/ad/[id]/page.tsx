import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { API_URL } from "@/lib/api";
import { AdEnquiryForm, type AdForm } from "@/components/AdEnquiryForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Enquire", robots: { index: false, follow: false } };

type Landing = { headline: string; text: string; businessName: string | null; city: string | null; image: string | null; phone: string | null; form?: AdForm };

/** The page an ad's click opens when the campaign has no listing or website of its own. Public. */
export default async function AdPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ utm_source?: string }> }) {
  const { id } = await params;
  const { utm_source: source } = await searchParams;
  const res = await fetch(`${API_URL}/v1/ads/landing/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) notFound();
  const ad = (await res.json()) as Landing;

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "16px 12px 40px" }} className="col">
      <section className="card" style={{ overflow: "hidden" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {ad.image ? <img src={ad.image} alt={ad.headline} style={{ width: "100%", display: "block" }} /> : null}
        <div className="pad col" style={{ gap: 8 }}>
          {ad.businessName ? <p className="small muted" style={{ margin: 0 }}>{ad.businessName}{ad.city ? ` · ${ad.city}` : ""}</p> : null}
          <h1 style={{ fontSize: 24, margin: 0 }}>{ad.headline}</h1>
          {ad.text ? <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{ad.text}</p> : null}
          {ad.phone ? <a className="btn btn-ai" href={`tel:${ad.phone}`} style={{ textAlign: "center" }}>📞 Call {ad.phone}</a> : null}
        </div>
      </section>
      <AdEnquiryForm campaignId={id} adSource={source} form={ad.form} />
    </div>
  );
}
