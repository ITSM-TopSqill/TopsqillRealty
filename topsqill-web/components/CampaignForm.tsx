"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { inr } from "@/lib/format";
import type { MyListing } from "@/lib/types";
import { PlacesPicker, type PickedPlace } from "./PlacesPicker";
import { AudienceSuggest } from "./AudienceSuggest";

const GOALS = ["Qualified buyers", "Site visits", "Brand awareness", "Tenants"];
const BUDGETS = [15000, 30000, 50000, 100000];
const STEPS = ["Reading buyer demand near the listing", "Choosing audiences and pincodes", "Writing ads in every format", "Forecasting leads"];

export function CampaignForm({ listings, preselect, plan }: { listings: MyListing[]; preselect?: string; plan?: import("./NewCampaignTabs").PlanStart }) {
  const router = useRouter();
  const [listingId, setListingId] = useState(listings.some((l) => l.id === preselect) ? preselect! : listings[0].id);
  const [goal, setGoal] = useState(GOALS[0]);
  const [budget, setBudget] = useState(plan?.budgetInr ?? 30000);
  const [days, setDays] = useState(plan ? Math.min(Math.max(plan.days, 3), 60) : 15);
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [extraPlaces, setExtraPlaces] = useState<PickedPlace[]>([]);
  const [excludePlaces, setExcludePlaces] = useState<PickedPlace[]>([]);
  const [step, setStep] = useState(-1);
  const [error, setError] = useState("");
  // The real minimum is whatever the admin has configured, not a fixed number.
  const [minBudget, setMinBudget] = useState(5000);
  useEffect(() => { clientApi<{ minCampaignInr: number }>("/v1/wallet/minimums").then((m) => setMinBudget(m.minCampaignInr)).catch(() => {}); }, []);

  async function build(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (budget < minBudget) { setError(`The minimum budget is ${inr(minBudget)}.`); return; }
    setStep(0);
    // The steps tick along while the server works, so the wait reads as progress.
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 900);
    try {
      const c = await clientApi<{ id: string }>("/v1/campaigns", {
        method: "POST", body: {
          listingId, goal, budgetInr: budget, days, notes: notes.trim() || undefined,
          extraPlaces: extraPlaces.length ? extraPlaces : undefined, excludePlaces: excludePlaces.length ? excludePlaces : undefined,
          ...(plan ? { planId: plan.id } : {}),
        },
      });
      router.push(`/campaigns/${c.id}`);
    } catch (err) { setError((err as Error).message); setStep(-1); }
    finally { clearInterval(timer); }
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
    <>
      <AudienceSuggest listingId={listingId} onApply={(v) => {
        setGoal((g) => GOALS.includes(v.goal) ? v.goal : g);
        setBudget(v.budgetInr);
        setExtraPlaces((prev) => [...prev, ...v.areas].slice(0, 8));
      }} />
      <form className="card pad" onSubmit={build}>
      <div className="field"><label htmlFor="listing">Listing to promote</label>
        <select id="listing" value={listingId} onChange={(e) => setListingId(e.target.value)}>
          {listings.map((l) => <option key={l.id} value={l.id}>{l.title} · {l.locality} · {inr(l.priceInr, l.purpose === "rent")}</option>)}
        </select>
      </div>

      <div className="field" style={{ marginTop: 12 }}><label>Goal</label>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {GOALS.map((g) => <button type="button" key={g} className={`chip ${goal === g ? "on" : ""}`} aria-pressed={goal === g} onClick={() => setGoal(g)}>{g}</button>)}
        </div>
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="budget">Total budget</label>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {BUDGETS.map((b) => <button type="button" key={b} className={`chip ${budget === b ? "on" : ""}`} aria-pressed={budget === b} onClick={() => setBudget(b)}>{inr(b)}</button>)}
          <input id="budget" type="number" min={minBudget} step={minBudget < 1000 ? 100 : 1000} value={budget} onChange={(e) => setBudget(Number(e.target.value))} style={{ width: 140 }} />
        </div>
        <p className="muted small" style={{ marginTop: 4 }}>Minimum {inr(minBudget)}</p>
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="days">Run for {days} days ({inr(Math.round(budget / Math.max(days, 1)))} a day)</label>
        <input id="days" type="range" min={3} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ accentColor: "#7B3DFF" }} />
      </div>

      <div style={{ marginTop: 12 }}>
        <PlacesPicker label="Also target these areas (optional)" hint="Beyond the listing's own locality." value={extraPlaces} onChange={setExtraPlaces} />
      </div>
      <div style={{ marginTop: 12 }}>
        <PlacesPicker label="Don't show ads in these areas (optional)" hint="Google always leaves these out. Facebook and Instagram can't when Meta's housing rules apply to property ads." value={excludePlaces} onChange={setExcludePlaces} />
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="notes">Anything the ads should mention (optional)</label>
        <textarea id="notes" rows={2} maxLength={400} value={notes} onChange={(e) => setNotes(e.target.value)}
          placeholder="Festive offer: no floor rise charges till Diwali" />
      </div>

      {error ? <p className="error" style={{ marginTop: 10 }}>{error}</p> : null}
      <button className="btn btn-ai" style={{ width: "100%", height: 48, marginTop: 16, fontSize: 16 }}>✨ Build my campaign</button>
      </form>
    </>
  );
}
