"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { CITIES } from "@/lib/options";
import { RequirementFieldInputs, EXPIRY_CHOICES, type ReqField } from "./RequirementFieldInputs";

/** Post a requirement in your own words: AI picks the kind of business, then businesses of that kind nearby are told. */

type Industry = { id: string; label: string; sector: string };
type Understood = {
  realEstate: boolean; industryId: string | null; choices: string[]; need: string; speciality: string;
  area: string; city: string; timeline: string; maxBudgetInr: number | null; fields?: Record<string, unknown>;
};
type Place = { label: string; lat: number; lng: number; locality: string | null; city: string | null };

const TIMELINES = ["Immediately", "Within 1 month", "1 to 3 months", "3 to 6 months", "Just exploring"];
const EXAMPLES = ["I need a dentist near Sector 56, Gurgaon", "Caterer for 200 guests in Pune next month", "Someone to fix a leaking tap in Andheri"];

export function RequirementComposer({ defaultCity }: { defaultCity?: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [u, setU] = useState<Understood | null>(null);
  const [industries, setIndustries] = useState<Industry[]>([]);
  const [industryId, setIndustryId] = useState("");
  const [schema, setSchema] = useState<ReqField[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [openDays, setOpenDays] = useState("");
  const [area, setArea] = useState("");
  const [city, setCity] = useState("");
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [timeline, setTimeline] = useState("");
  const [budget, setBudget] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "read" | "where" | "post">("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ id: string; notified: number; reach: string | null; private: boolean } | null>(null);

  useEffect(() => {
    clientApi<{ industries: Industry[] }[]>("/v1/business/industries")
      .then((g) => setIndustries(g.flatMap((x) => x.industries).filter((i) => i.sector !== "realty")))
      .catch(() => setIndustries([]));
  }, []);
  // Each type of business asks its own questions; what was typed is carried across.
  useEffect(() => {
    if (!industryId) { setSchema([]); return; }
    let gone = false;
    clientApi<{ fields: ReqField[] }>(`/v1/business/requirements/fields?industryId=${industryId}`)
      .then((r) => { if (!gone) setSchema(r.fields); }).catch(() => { if (!gone) setSchema([]); });
    return () => { gone = true; };
  }, [industryId]);

  const label = (id: string) => industries.find((i) => i.id === id)?.label ?? id;

  async function read(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setBusy("read");
    try {
      const r = await clientApi<Understood>("/v1/business/requirements/understand", { method: "POST", body: { text } });
      setU(r); setIndustryId(r.industryId ?? ""); setArea(r.area);
      setValues({ ...Object.fromEntries(Object.entries(r.fields ?? {}).map(([k, v]) => [k, String(v)])), need: r.need }); setCity(r.city || defaultCity || "");
      setTimeline(r.timeline || "Within 1 month"); setBudget(r.maxBudgetInr ? String(r.maxBudgetInr) : ""); setPin(null);
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(""); }
  }

  function locate() {
    if (!navigator.geolocation) { setErr("Your browser can't share a location. Type the area instead."); return; }
    setErr(""); setBusy("where");
    navigator.geolocation.getCurrentPosition(async (p) => {
      const lat = p.coords.latitude, lng = p.coords.longitude;
      const at = await clientApi<Place | null>(`/v1/geo/reverse?lat=${lat}&lng=${lng}`).catch(() => null);
      setPin({ lat, lng });
      if (at) { setArea(at.locality ?? at.label); if (at.city) setCity(at.city); }
      setBusy("");
    }, () => { setErr("Couldn't get your location. Type the area instead."); setBusy(""); }, { timeout: 10_000 });
  }

  async function post() {
    if (!industryId) { setErr("Choose the type of business you need."); return; }
    const missing = schema.find((f) => f.required && !values[f.key]?.trim());
    if (missing) { setErr(`Fill in "${missing.label}".`); return; }
    if (!city.trim()) { setErr("Add your city, so nearby businesses can be told."); return; }
    setErr(""); setBusy("post");
    try {
      let at = pin;
      if (!at && area.trim()) {
        const found = await clientApi<{ items: Place[] }>(`/v1/geo/search?q=${encodeURIComponent(`${area}, ${city}`)}`).catch(() => ({ items: [] as Place[] }));
        if (found.items[0]) at = { lat: found.items[0].lat, lng: found.items[0].lng };
      }
      const r = await clientApi<{ id: string; notified: number; reach: string | null; private: boolean }>("/v1/business/requirements", {
        method: "POST",
        body: {
          industryId, need: values.need?.trim() || text.trim().slice(0, 160),
          // Only the questions this type asks.
          fields: Object.fromEntries(schema.map((f) => [f.key, values[f.key]?.trim()]).filter(([, v]) => v)),
          openDays: openDays ? Number(openDays) : undefined, speciality: u?.speciality || undefined,
          city: city.trim(), area: area.trim() || undefined, lat: at?.lat, lng: at?.lng,
          timeline: timeline || undefined, maxBudgetInr: Number(budget) || undefined, note: note.trim() || undefined,
        },
      });
      setDone(r);
      router.refresh(); // the lists under the box pick it up
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(""); }
  }

  if (done) {
    return (
      <div className="card pad">
        <h2 style={{ fontSize: 20 }}>✓ Your requirement is posted</h2>
        <p style={{ marginTop: 8 }}>
          {done.notified
            ? <>We told <b>{done.notified}</b> {done.notified === 1 ? "business" : "businesses"} ({label(industryId)}) {done.reach}. Their replies arrive in your messages.</>
            : <>No {label(industryId)} business is on Topsqill near you yet. We&apos;ll alert you when one joins.</>}
        </p>
        {done.private ? <p className="small muted" style={{ marginTop: 6 }}>This one is private: only you and the businesses told can see it.</p> : null}
        <div className="row" style={{ gap: 8, marginTop: 14 }}>
          <Link href={`/requirements/business/${done.id}`} className="btn btn-ai sm">View it</Link>
          <button type="button" className="btn btn-o sm" onClick={() => { setDone(null); setU(null); setText(""); setNote(""); }}>Post another</button>
        </div>
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: 14 }}>
      <form className="card pad" onSubmit={read}>
        <div className="field">
          <label htmlFor="req-need-text">What do you need?</label>
          <textarea id="req-need-text" rows={3} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} placeholder={`e.g. ${EXAMPLES[0]}`} />
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {EXAMPLES.map((x) => <button key={x} type="button" className="chip" onClick={() => setText(x)}>{x}</button>)}
        </div>
        <div className="spread" style={{ marginTop: 12, gap: 8, flexWrap: "wrap" }}>
          <Link href="/requirements/new?sector=realty" className="small muted">Looking to buy or rent property? Use the property form →</Link>
          <button className="btn btn-ai" disabled={busy !== "" || text.trim().length < 3}>{busy === "read" ? "Reading…" : "Continue →"}</button>
        </div>
      </form>

      {u?.realEstate ? (
        <div className="card pad">
          <p>This looks like a property search. The property form matches it to homes by city, locality and budget.</p>
          <Link href="/requirements/new?sector=realty" className="btn btn-ai sm">Open the property form</Link>
        </div>
      ) : u ? (
        <div className="card pad col" style={{ gap: 12 }}>
          <b>Check what we understood</b>
          {!u.industryId && u.choices.length ? (
            <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span className="small muted">Did you mean:</span>
              {u.choices.map((id) => <button key={id} type="button" className={`chip${industryId === id ? " on" : ""}`} onClick={() => setIndustryId(id)}>{label(id)}</button>)}
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="req-type">Type of business</label>
            <select id="req-type" value={industryId} onChange={(e) => setIndustryId(e.target.value)}>
              <option value="">Pick one…</option>
              {industries.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
            </select>
          </div>
          {schema.length ? <RequirementFieldInputs fields={schema} values={values} onChange={(k, v) => setValues((x) => ({ ...x, [k]: v }))} /> : null}
          <div className="bf-grid">
            <div className="field"><label htmlFor="req-area">Area or pincode</label>
              <input id="req-area" value={area} onChange={(e) => { setArea(e.target.value); setPin(null); }} maxLength={160} placeholder="e.g. Sector 56" />
            </div>
            <div className="field"><label htmlFor="req-city">City</label>
              <input id="req-city" list="req-cities" value={city} onChange={(e) => { setCity(e.target.value); setPin(null); }} maxLength={120} />
              <datalist id="req-cities">{CITIES.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
          </div>
          <div>
            <button type="button" className="btn btn-o sm" disabled={busy !== ""} onClick={locate}>{busy === "where" ? "Locating…" : "📍 Use my location"}</button>
            {pin ? <span className="small muted" style={{ marginLeft: 8 }}>Using your exact location.</span> : null}
          </div>
          <div className="bf-grid">
            <div className="field"><label htmlFor="req-when">When</label>
              <select id="req-when" value={timeline} onChange={(e) => setTimeline(e.target.value)}>{TIMELINES.map((t) => <option key={t}>{t}</option>)}</select>
            </div>
            <div className="field"><label htmlFor="req-budget">Budget in ₹ (optional)</label>
              <input id="req-budget" type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} />
            </div>
          </div>
          <div className="field"><label htmlFor="req-open">Keep it open for</label>
            <select id="req-open" value={openDays} onChange={(e) => setOpenDays(e.target.value)}>
              <option value="">Automatic, based on when you need it</option>
              {EXPIRY_CHOICES.map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="req-more">Anything else (optional)</label>
            <textarea id="req-more" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-ai" disabled={busy !== ""} onClick={post}>{busy === "post" ? "Posting…" : "Post requirement"}</button>
          </div>
        </div>
      ) : null}
      {err ? <p className="error">{err}</p> : null}
    </div>
  );
}
