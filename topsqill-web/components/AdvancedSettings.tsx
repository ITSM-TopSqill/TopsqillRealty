"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";

export type Advanced = {
  objective?: "leads" | "traffic" | "awareness";
  leadForm?: "volume" | "intent";
  optimizeFor?: "leads" | "quality_leads";
  ageMin?: number; ageMax?: number;
  genders?: "all" | "men" | "women";
  interests?: { id: string; name: string }[];
  advantageAudience?: boolean;
  placements?: "automatic" | { facebook: string[]; instagram: string[] };
  bidStrategy?: "lowest_cost" | "cost_cap";
  costCapInr?: number;
};

const FB: [string, string][] = [["feed", "Feed"], ["story", "Stories"], ["facebook_reels", "Reels"], ["marketplace", "Marketplace"], ["video_feeds", "Video feeds"], ["search", "Search results"], ["right_hand_column", "Right column"], ["instream_video", "In-stream videos"]];
const IG: [string, string][] = [["stream", "Feed"], ["story", "Stories"], ["reels", "Reels"], ["profile_feed", "Profile feed"], ["ig_search", "Search results"]];
const AGES = Array.from({ length: 48 }, (_, i) => 18 + i);

function Choice<T extends string>({ value, options, onChange, name }: { value: T; options: [T, string, string?][]; onChange: (v: T) => void; name: string }) {
  return (
    <div style={{ display: "grid", gap: 6 }} role="radiogroup" aria-label={name}>
      {options.map(([v, label, hint]) => (
        <label key={v} style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer", fontWeight: 400 }}>
          <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} style={{ marginTop: 3 }} />
          <span><b style={{ fontWeight: 700 }}>{label}</b>{hint ? <span className="muted small"> · {hint}</span> : null}</span>
        </label>
      ))}
    </div>
  );
}

/**
 * Ads Manager style settings for Facebook and Instagram. Optional: left alone, a campaign runs
 * with the defaults (lead form, Advantage+ audience, automatic placements, lowest cost).
 * Editable while the campaign is a draft or sent back; read-only afterwards.
 */
export function AdvancedSettings({ campaignId, initial, editable, property }: {
  campaignId: string; initial: Advanced | null; editable: boolean; property: boolean;
}) {
  const router = useRouter();
  const [a, setA] = useState<Advanced>(initial ?? {});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; path: string[]; audience: number | null }[]>([]);
  const [note, setNote] = useState("");
  const set = (p: Partial<Advanced>) => { setA((x) => ({ ...x, ...p })); setMsg(null); };

  const objective = a.objective ?? "leads";
  const manual = a.placements && a.placements !== "automatic" ? a.placements : null;
  const narrowed = useMemo(() => (a.ageMin != null && a.ageMin !== 18 && a.ageMin !== 25) || (a.ageMax != null && a.ageMax < 65) || (a.genders != null && a.genders !== "all") || !!a.interests?.length, [a]);

  useEffect(() => {
    if (!editable || q.trim().length < 2) { setHits([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await clientApi<{ items: typeof hits; note?: string }>(`/v1/campaigns/targeting/interests?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal });
        setHits(r.items); setNote(r.note ?? "");
      } catch { /* typing on */ }
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, editable]);

  async function save(next: Advanced) {
    setBusy(true); setMsg(null);
    try {
      await clientApi(`/v1/campaigns/${campaignId}/advanced`, { method: "PATCH", body: { advanced: next } });
      setA(next);
      setMsg({ ok: true, text: Object.keys(next).length ? "Saved. These settings are used when the ads start." : "Back to the recommended defaults." });
      router.refresh();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  const togglePlacement = (side: "facebook" | "instagram", p: string) => {
    const cur = manual ?? { facebook: [], instagram: [] };
    const list = cur[side].includes(p) ? cur[side].filter((x) => x !== p) : [...cur[side], p];
    set({ placements: { ...cur, [side]: list } });
  };

  const off = !editable;
  return (
    <details className="card pad" style={{ marginBottom: 16 }} open={!!initial && Object.keys(initial).length > 0 && editable}>
      <summary style={{ cursor: "pointer", fontWeight: 800, fontSize: 16 }}>
        Advanced settings <span className="muted small" style={{ fontWeight: 400 }}>· optional, for Facebook and Instagram</span>
      </summary>
      {!editable ? <p className="muted small" style={{ marginTop: 8 }}>These were locked in when the campaign was sent for review.</p> : null}

      <fieldset disabled={off || busy} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 18, marginTop: 14 }}>
        <div>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>What should the ads do?</h3>
          <Choice name="objective" value={objective} onChange={(v) => set({ objective: v })} options={[
            ["leads", "Get enquiries", "people fill a short form without leaving Facebook or Instagram"],
            ["traffic", "Get visits", "people tap through to your listing page"],
            ["awareness", "Get seen", "show the ad to as many people nearby as possible"],
          ]} />
          {objective !== "leads" ? <p className="muted small" style={{ marginTop: 6 }}>Enquiries still reach you when visitors message you from the listing page, credited to this campaign.</p> : null}
        </div>

        {objective === "leads" ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 14 }}>
            <div>
              <h3 style={{ fontSize: 14, marginBottom: 8 }}>Form</h3>
              <Choice name="leadForm" value={a.leadForm ?? "volume"} onChange={(v) => set({ leadForm: v })} options={[
                ["volume", "More enquiries", "quickest to fill in"],
                ["intent", "Higher intent", "adds a review step, so fewer but more serious"],
              ]} />
            </div>
            <div>
              <h3 style={{ fontSize: 14, marginBottom: 8 }}>Find people who</h3>
              <Choice name="optimizeFor" value={a.optimizeFor ?? "leads"} onChange={(v) => set({ optimizeFor: v })} options={[
                ["leads", "Are likely to enquire"],
                ["quality_leads", "Are likely to follow through", "Meta's quality-lead goal"],
              ]} />
            </div>
          </div>
        ) : null}

        <div>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>Who should see them</h3>
          {property ? <p className="muted small" style={{ marginBottom: 8 }}>Property ads can run under Meta&apos;s housing rules. Then age and gender stay open to everyone, whatever you pick here.</p> : null}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="ageMin">Age from</label>
              <select id="ageMin" value={a.ageMin ?? ""} onChange={(e) => set({ ageMin: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">Any</option>{AGES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="ageMax">to</label>
              <select id="ageMax" value={a.ageMax ?? ""} onChange={(e) => set({ ageMax: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">65+</option>{AGES.slice(0, -1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="genders">Gender</label>
              <select id="genders" value={a.genders ?? "all"} onChange={(e) => set({ genders: e.target.value as Advanced["genders"] })}>
                <option value="all">Everyone</option><option value="women">Women</option><option value="men">Men</option>
              </select>
            </div>
          </div>

          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="interest">Interests (optional, up to 10)</label>
            {a.interests?.length ? (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                {a.interests.map((i) => (
                  <span key={i.id} className="chip on" style={{ height: 30 }}>
                    {i.name}
                    {editable ? <button type="button" aria-label={`Remove ${i.name}`} onClick={() => set({ interests: a.interests!.filter((x) => x.id !== i.id) })} style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }}>×</button> : null}
                  </span>
                ))}
              </div>
            ) : null}
            {editable ? (
              <>
                <input id="interest" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. baking, home loans, weddings" autoComplete="off" />
                {note ? <p className="muted small" style={{ marginTop: 4 }}>{note}</p> : null}
                {hits.length ? (
                  <div className="card" style={{ marginTop: 4, padding: 4, maxHeight: 220, overflow: "auto" }}>
                    {hits.map((h) => (
                      <button key={h.id} type="button" className="small" style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 8px", background: "none", border: 0, cursor: "pointer" }}
                        disabled={(a.interests?.length ?? 0) >= 10 || !!a.interests?.some((x) => x.id === h.id)}
                        onClick={() => { set({ interests: [...(a.interests ?? []), { id: h.id, name: h.name }] }); setQ(""); setHits([]); }}>
                        <b>{h.name}</b>
                        <span className="muted"> {h.path.slice(0, -1).join(" › ")}{h.audience ? ` · up to ${h.audience.toLocaleString("en-IN")} people` : ""}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>

          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8, fontWeight: 400 }}>
            <input type="checkbox" checked={!narrowed && (a.advantageAudience ?? true)} disabled={narrowed} onChange={(e) => set({ advantageAudience: e.target.checked })} style={{ marginTop: 3 }} />
            <span><b>Let Meta find more people like this</b> <span className="muted small">(Advantage+ audience){narrowed ? " · off, so your age, gender and interests are kept exactly" : " · recommended"}</span></span>
          </label>
        </div>

        <div>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>Where they appear</h3>
          <Choice name="placements" value={manual ? "manual" : "automatic"} onChange={(v) => set({ placements: v === "automatic" ? "automatic" : { facebook: ["feed"], instagram: ["stream", "story"] } })} options={[
            ["automatic", "Automatic", "Meta places them where they work best (recommended)"],
            ["manual", "Let me choose"],
          ]} />
          {manual ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10, marginTop: 10 }}>
              {([["facebook", "Facebook", FB], ["instagram", "Instagram", IG]] as const).map(([side, label, list]) => (
                <div key={side}>
                  <div className="small" style={{ fontWeight: 700, marginBottom: 4 }}>{label}</div>
                  {list.map(([p, name]) => (
                    <label key={p} style={{ display: "flex", gap: 8, fontWeight: 400 }} className="small">
                      <input type="checkbox" checked={manual[side].includes(p)} onChange={() => togglePlacement(side, p)} /> {name}
                    </label>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {objective !== "awareness" ? <div>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>Bidding</h3>
          <Choice name="bid" value={a.bidStrategy ?? "lowest_cost"} onChange={(v) => set({ bidStrategy: v })} options={[
            ["lowest_cost", "Most results for the budget", "recommended"],
            ["cost_cap", "Cap the cost per result", "may spend less of the budget if results cost more"],
          ]} />
          {a.bidStrategy === "cost_cap" ? (
            <div className="field" style={{ marginTop: 8, maxWidth: 260 }}>
              <label htmlFor="cap">Most you&apos;ll pay per {objective === "leads" ? "enquiry" : "visit"} (₹)</label>
              <input id="cap" type="number" min={1} value={a.costCapInr ?? ""} onChange={(e) => set({ costCapInr: e.target.value ? Number(e.target.value) : undefined })} />
            </div>
          ) : null}
        </div> : null}
      </fieldset>

      {editable ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
          <button className="btn btn-ai" disabled={busy} onClick={() => save(a)}>{busy ? "Saving…" : "Save settings"}</button>
          <button className="btn btn-o" disabled={busy} onClick={() => { setQ(""); save({}); }}>Use recommended defaults</button>
          {msg ? <span className={msg.ok ? "small" : "error"} role="status">{msg.text}</span> : null}
        </div>
      ) : null}
    </details>
  );
}
