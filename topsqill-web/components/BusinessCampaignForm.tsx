"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { inr, imageUrl } from "@/lib/format";
import type { Media } from "@/lib/types";
import { PlacesPicker, type PickedPlace } from "./PlacesPicker";

export type CampaignListing = { id: string; name: string; status: string; fields: Record<string, unknown>; cover?: Media | null };

const STEPS = ["Reading the listing's photos and details", "Writing ads for Facebook, Instagram and Google", "Setting up targeting around you"];

/**
 * Promote one of a business's own listings. The ads are written from that listing (photos, name, price,
 * description), aimed at the business's city, and the leads land on the business's own board.
 * Goals come from the business's industry, and the budget starts at a realistic daily spend.
 */
export function BusinessCampaignForm({ businessId, businessName, city, listings, objectives, preselect, plan }: {
  plan?: import("./NewCampaignTabs").PlanStart;
  businessId: string; businessName: string; city: string | null; listings: CampaignListing[]; objectives: string[]; preselect?: string;
}) {
  const router = useRouter();
  const live = listings.filter((l) => l.status === "active");
  const [listingId, setListingId] = useState(live.some((l) => l.id === preselect) ? preselect! : live[0]?.id ?? "");
  const [goal, setGoal] = useState(plan?.goal ?? objectives[0] ?? "Lead generation");
  const [days, setDays] = useState(plan ? Math.min(Math.max(plan.days, 3), 60) : 15);
  const [minBudget, setMinBudget] = useState(5000);
  const [budget, setBudget] = useState(plan?.budgetInr ?? 6000);
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [extraPlaces, setExtraPlaces] = useState<PickedPlace[]>([]);
  const [excludePlaces, setExcludePlaces] = useState<PickedPlace[]>([]);
  const [step, setStep] = useState(-1);
  const [error, setError] = useState("");

  useEffect(() => {
    clientApi<{ minCampaignInr: number }>("/v1/wallet/minimums").then((m) => {
      setMinBudget(m.minCampaignInr);
      setBudget((b) => Math.max(b, m.minCampaignInr));
    }).catch(() => {});
  }, []);

  // A small local business does best with a steady ₹400-₹800 a day: enough for the ads to learn, not enough to waste.
  const suggestions = useMemo(() => [...new Set([400, 600, 1000, 2000].map((d) => Math.max(minBudget, Math.round((d * days) / 500) * 500)))], [days, minBudget]);
  const perDay = Math.round(budget / Math.max(days, 1));

  async function build(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!listingId) { setError("Pick a listing to promote."); return; }
    if (budget < minBudget) { setError(`The minimum budget is ${inr(minBudget)}.`); return; }
    if (perDay < 300) { setError("That's under ₹300 a day - the ads would barely show. Add budget or run it for fewer days."); return; }
    setStep(0);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 900);
    try {
      const c = await clientApi<{ id: string }>("/v1/campaigns", {
        method: "POST", body: {
          businessId, businessListingId: listingId, goal, budgetInr: budget, days, notes: notes.trim() || undefined,
          extraPlaces: extraPlaces.length ? extraPlaces : undefined, excludePlaces: excludePlaces.length ? excludePlaces : undefined,
          ...(plan ? { planId: plan.id } : {}),
        },
      });
      router.push(`/campaigns/${c.id}`);
    } catch (err) { setError((err as Error).message); setStep(-1); }
    finally { clearInterval(timer); }
  }

  if (!live.length) {
    return (
      <div className="card pad">
        <b>Publish a listing first</b>
        <p className="small muted" style={{ marginTop: 4 }}>A campaign promotes one of {businessName}&apos;s live listings, using its photos and details.</p>
        <a href={`/my-business/${businessId}?tab=listings`} className="btn btn-ai" style={{ marginTop: 10 }}>Go to listings</a>
      </div>
    );
  }

  if (step >= 0) {
    return (
      <div className="card pad" aria-live="polite">
        <h2 style={{ fontSize: 18, marginBottom: 10 }}>Building your campaign…</h2>
        {STEPS.map((s, i) => (
          <div key={s} className="row" style={{ gap: 10, padding: "6px 0", fontWeight: 700, color: i <= step ? "var(--ink)" : "var(--ink3)" }}>
            <span style={{ width: 22, height: 22, borderRadius: "50%", display: "grid", placeItems: "center", color: "#fff", fontSize: 12,
              background: i < step ? "#12B76A" : i === step ? "var(--brand)" : "var(--chip)" }}>{i < step ? "✓" : i + 1}</span>
            {s}
          </div>
        ))}
      </div>
    );
  }

  return (
    <form className="card pad" onSubmit={build}>
      {!city ? (
        <p className="error small" style={{ marginBottom: 10 }}>
          Add {businessName}&apos;s city first (<a href={`/my-business/${businessId}/edit`}>Edit business</a>): ads are shown to people near you.
        </p>
      ) : null}

      <div className="field"><label>Listing to promote</label>
        <div className="lgrid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(160px,1fr))", gap: 10 }}>
          {live.map((l) => {
            const cover = imageUrl(l.cover, "thumb");
            const price = Number(l.fields?.priceInr) || null;
            const on = l.id === listingId;
            return (
              <button type="button" key={l.id} onClick={() => setListingId(l.id)} aria-pressed={on} className="card"
                style={{ padding: 0, overflow: "hidden", textAlign: "left", cursor: "pointer", outline: on ? "2px solid var(--vio)" : "none" }}>
                <div style={{ aspectRatio: "4/3", background: cover ? `center/cover url(${cover})` : "var(--chip)" }} />
                <div style={{ padding: "8px 10px" }}>
                  <div className="small" style={{ fontWeight: 800, lineHeight: 1.25 }}>{l.name}</div>
                  {price ? <div className="small muted">{inr(price)}</div> : null}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="field" style={{ marginTop: 14 }}><label>Goal</label>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {objectives.map((g) => <button type="button" key={g} className={`chip ${goal === g ? "on" : ""}`} aria-pressed={goal === g} onClick={() => setGoal(g)}>{g}</button>)}
        </div>
        <p className="muted small" style={{ marginTop: 4 }}>Goals that work best for your industry, best first.</p>
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="bc-days">Run for {days} days</label>
        <input id="bc-days" type="range" min={3} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ accentColor: "#7B3DFF" }} />
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="bc-budget">Total budget ({inr(perDay)} a day)</label>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {suggestions.map((b) => <button type="button" key={b} className={`chip ${budget === b ? "on" : ""}`} aria-pressed={budget === b} onClick={() => setBudget(b)}>{inr(b)}</button>)}
          <input id="bc-budget" type="number" min={minBudget} step={500} value={budget} onChange={(e) => setBudget(Number(e.target.value))} style={{ width: 140 }} />
        </div>
        <p className="muted small" style={{ marginTop: 4 }}>
          Suggested for a local business: {inr(suggestions[1] ?? suggestions[0])} ({inr(Math.round((suggestions[1] ?? suggestions[0]) / days))} a day). Minimum {inr(minBudget)}.
        </p>
      </div>

      <div style={{ marginTop: 12 }}>
        <PlacesPicker label="Also target these areas (optional)" hint={`Beyond ${city ?? "your city"}.`} value={extraPlaces} onChange={setExtraPlaces} />
      </div>
      <div style={{ marginTop: 12 }}>
        <PlacesPicker label="Don't show ads in these areas (optional)" value={excludePlaces} onChange={setExcludePlaces} />
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="bc-notes">Anything the ads should mention (optional)</label>
        <textarea id="bc-notes" rows={2} maxLength={400} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Free delivery in Bandra this week" />
      </div>

      {error ? <p className="error" style={{ marginTop: 10 }}>{error}</p> : null}
      <button className="btn btn-ai" style={{ width: "100%", height: 48, marginTop: 16, fontSize: 16 }} disabled={!city}>✨ Build my campaign</button>
      <p className="small muted" style={{ marginTop: 8 }}>Nothing is spent until you review the ads and launch.</p>
    </form>
  );
}
