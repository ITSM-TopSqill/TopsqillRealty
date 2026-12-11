"use client";

import { useState } from "react";
import Link from "next/link";
import { Empty } from "@/components/ui";
import { CampaignForm } from "@/components/CampaignForm";
import { CreativeCampaignForm } from "@/components/CreativeCampaignForm";
import { BusinessCampaignForm, type CampaignListing } from "@/components/BusinessCampaignForm";
import type { MyListing } from "@/lib/types";

const TABS = [
  { key: "listing", label: "From a listing" },
  { key: "creative", label: "From a creative" },
  { key: "video", label: "From a video" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/**
 * Three ways to start a campaign for one business: promote one of its live listings (a property for a
 * real estate business, a product or service for any other), or run ads from a photo or video.
 */
export type PlanStart = { id: string; goal: string; budgetInr: number; days: number; notes: string | null };

export function NewCampaignTabs({ listings, preselect, business, plan }: {
  /** Running one of the business's marketing plans: the form starts from it. */
  plan?: PlanStart;
  listings: MyListing[]; preselect?: string;
  /** Any business other than real estate: its own listings, goals and city. */
  business?: { id: string; name: string; city: string | null; objectives: string[]; listings: CampaignListing[]; realty: boolean };
}) {
  const [tab, setTab] = useState<Tab>("listing");

  return (
    <div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
        {TABS.map((t) => (
          <button key={t.key} type="button" className={`chip ${tab === t.key ? "on" : ""}`} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "listing" ? (
        business && !business.realty
          ? <BusinessCampaignForm businessId={business.id} businessName={business.name} city={business.city} listings={business.listings} objectives={business.objectives} preselect={preselect} plan={plan} />
          : listings.length
            ? <CampaignForm listings={listings} preselect={preselect} plan={plan} />
            : <Empty title="Add a property first" text="This option promotes one of your live property listings."
                action={<Link href={`/listings/new${business ? `?business=${business.id}` : ""}`} className="btn btn-ai">Add a property</Link>} />
      ) : null}
      {tab === "creative" ? <CreativeCampaignForm kind="creative" businessId={business?.id} defaultCity={business?.city ?? undefined} /> : null}
      {tab === "video" ? <CreativeCampaignForm kind="video" businessId={business?.id} defaultCity={business?.city ?? undefined} /> : null}
    </div>
  );
}
