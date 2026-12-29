"use client";

import { useEffect, useMemo, useState } from "react";
import { objectiveForGoal } from "@/lib/objective";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { formAdvice } from "@/lib/form-advice";
import { AudiencePicker } from "./AudiencePicker";
import { ForPlatforms } from "./PlatformChoice";

export type Advanced = {
  objective?: "leads" | "traffic" | "awareness";
  leadForm?: "volume" | "intent";
  optimizeFor?: "leads" | "quality_leads";
  ageMin?: number; ageMax?: number;
  genders?: "all" | "men" | "women";
  interests?: { id: string; name: string }[];
  advantageAudience?: boolean;
  placements?: "automatic" | { facebook: string[]; instagram: string[] };
  whatsappStatus?: boolean;
  bidStrategy?: "lowest_cost" | "cost_cap";
  costCapInr?: number;
  budgetType?: "daily" | "lifetime";
  startDate?: string;
  schedule?: { days: number[]; fromHour: number; toHour: number };
  languages?: { key: number; name: string }[];
  frequencyCap?: { times: number; days: number };
  form?: {
    introTitle?: string; introText?: string; askTimeline?: boolean;
    extraFields?: string[];
    questions?: { label: string; options?: string[] }[];
    thanksTitle?: string; thanksBody?: string; thanksButton?: "website" | "call"; phone?: string; whatsappReply?: string;
  };
  textVariants?: boolean;
  enhancements?: Partial<Record<EnhKey, boolean>>;
  audiences?: { include?: string[]; exclude?: string[] };
};

type EnhKey = "touchups" | "animation" | "fitPlacements" | "buttonText" | "rearrangeText" | "comments";
const ENH: [EnhKey, string, string][] = [
  ["touchups", "Touch up photos", "brightness, contrast, sharpness"],
  ["animation", "Animate photos", "gentle movement on still photos"],
  ["fitPlacements", "Fit each placement", "crop and resize for Stories, Reels and feeds"],
  ["buttonText", "Improve the button text", "Meta may reword the button"],
  ["rearrangeText", "Rearrange your text", "your own lines, moved between text, headline and description"],
  ["comments", "Show comments under the ad", ""],
];

const EXTRA: [string, string][] = [["CITY", "City"], ["POST_CODE", "PIN code"], ["WHATSAPP_NUMBER", "WhatsApp number"], ["COMPANY_NAME", "Company name"], ["JOB_TITLE", "Job title"]];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOURS = Array.from({ length: 25 }, (_, h) => h);
const hourLabel = (h: number) => (h === 0 || h === 24 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} am` : `${h - 12} pm`);

/** A search box that asks Topsqill's server (which asks Meta) and adds what's picked as a chip. */
function MetaSearch<T extends { name: string }>({ id, label, path, placeholder, picked, max, keyOf, onChange, describe }: {
  id: string; label: string; path: string; placeholder: string; picked: T[]; max: number;
  keyOf: (x: T) => string; onChange: (v: T[]) => void; describe?: (x: any) => string;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<any[]>([]);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await clientApi<{ items: any[]; note?: string }>(`${path}?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal });
        setHits(r.items); setNote(r.note ?? "");
      } catch { /* typing on */ }
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, path]);
  return (
    <div className="field" style={{ marginTop: 12 }}>
      <label htmlFor={id}>{label}</label>
      {picked.length ? (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
          {picked.map((i) => (
            <span key={keyOf(i)} className="chip on" style={{ height: 30 }}>
              {i.name}
              <button type="button" aria-label={`Remove ${i.name}`} onClick={() => onChange(picked.filter((x) => keyOf(x) !== keyOf(i)))} style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }}>×</button>
            </span>
          ))}
        </div>
      ) : null}
      <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} autoComplete="off" />
      {note ? <p className="muted small" style={{ marginTop: 4 }}>{note}</p> : null}
      {hits.length ? (
        <div className="card" style={{ marginTop: 4, padding: 4, maxHeight: 220, overflow: "auto" }}>
          {hits.map((h) => (
            <button key={keyOf(h)} type="button" className="small" style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 8px", background: "none", border: 0, cursor: "pointer" }}
              disabled={picked.length >= max || picked.some((x) => keyOf(x) === keyOf(h))}
              onClick={() => { onChange([...picked, h]); setQ(""); setHits([]); }}>
              <b>{h.name}</b>{describe ? <span className="muted"> {describe(h)}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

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

type Form = NonNullable<Advanced["form"]>;

/** The enquiry form people fill in on Facebook/Instagram: intro, questions, thank-you screen. */
function LeadFormEditor({ form, onChange }: { form: Form; onChange: (f: Form) => void }) {
  const f = form;
  const up = (p: Partial<Form>) => onChange({ ...f, ...p });
  const qs = f.questions ?? [];
  const setQ = (i: number, p: Partial<{ label: string; options?: string[] }>) => up({ questions: qs.map((q, j) => (j === i ? { ...q, ...p } : q)) });
  return (
    <div>
            <p className="muted small" style={{ marginBottom: 8 }}>These are the questions on your Facebook and Instagram form, and on the page that clicks from Google and other ads open. Name, phone and email are always there.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12 }}>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="introTitle">Intro heading (optional)</label>
          <input id="introTitle" maxLength={60} value={f.introTitle ?? ""} onChange={(e) => up({ introTitle: e.target.value || undefined })} placeholder="e.g. Fresh cakes, made to order" />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="introText">Intro text (optional)</label>
          <input id="introText" maxLength={300} value={f.introText ?? ""} onChange={(e) => up({ introText: e.target.value || undefined })} placeholder="One or two lines on what happens next" />
        </div>
      </div>

      <div className="small" style={{ marginTop: 10, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 6, fontWeight: 400 }}>
          <input type="checkbox" checked={f.askTimeline !== false} onChange={(e) => up({ askTimeline: e.target.checked ? undefined : false })} /> When they need it
        </label>
        {EXTRA.map(([k, label]) => {
          const on = !!f.extraFields?.includes(k);
          return (
            <label key={k} style={{ display: "flex", gap: 6, fontWeight: 400 }}>
              <input type="checkbox" checked={on} onChange={() => up({ extraFields: on ? f.extraFields!.filter((x) => x !== k) : [...(f.extraFields ?? []), k] })} /> {label}
            </label>
          );
        })}
      </div>

      {formAdvice(f).length ? (
        <div role="note" className="small" style={{ marginTop: 10, padding: "8px 12px", borderRadius: 10, background: "rgba(247,144,9,.10)", border: "1px solid rgba(247,144,9,.35)" }}>
          <b>Get more people to send the form</b>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{formAdvice(f).map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      ) : null}

      <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
        {qs.map((q, i) => (
          <div key={i} className="card field" style={{ padding: 10, display: "grid", gap: 6, margin: 0 }}>
            <div className="spread"><b className="small">Your question {i + 1}</b>
              <button type="button" className="btn btn-g sm" onClick={() => up({ questions: qs.filter((_, j) => j !== i) })}>Remove</button></div>
            <input aria-label={`Question ${i + 1}`} maxLength={80} value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} placeholder="e.g. Which flavour would you like?" />
            <input aria-label={`Choices for question ${i + 1}`} value={(q.options ?? []).join(", ")}
              onChange={(e) => setQ(i, { options: e.target.value.split(",").map((x) => x.trimStart()).filter((x, j, all) => x || j === all.length - 1) })}
              placeholder="Choices, separated by commas (leave empty for a written answer)" />
          </div>
        ))}
        {qs.length < 3 ? <button type="button" className="btn btn-o sm" style={{ justifySelf: "start" }} onClick={() => up({ questions: [...qs, { label: "" }] })}>+ Add your own question</button> : null}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12, marginTop: 12 }}>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="thanksTitle">Thank-you heading (optional)</label>
          <input id="thanksTitle" maxLength={60} value={f.thanksTitle ?? ""} onChange={(e) => up({ thanksTitle: e.target.value || undefined })} placeholder="Thanks! We'll be in touch shortly." />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="thanksBody">Thank-you message (optional)</label>
          <input id="thanksBody" maxLength={160} value={f.thanksBody ?? ""} onChange={(e) => up({ thanksBody: e.target.value || undefined })} placeholder="We'll call you within the hour." />
        </div>
      </div>
      <div style={{ marginTop: 10 }}>
        <Choice name="thanksButton" value={f.thanksButton ?? "website"} onChange={(v) => up({ thanksButton: v })} options={[
          ["website", "Button opens your listing page"],
          ["call", "Button calls you"],
        ]} />
        {f.thanksButton === "call" ? (
          <div className="field" style={{ marginTop: 6, maxWidth: 260 }}>
            <label htmlFor="callPhone">Phone number to call</label>
            <input id="callPhone" type="tel" value={f.phone ?? ""} onChange={(e) => up({ phone: e.target.value })} placeholder="98XXXXXXXX" />
          </div>
        ) : null}
      </div>
      <div style={{ marginTop: 12 }}>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400 }}>
          <input type="checkbox" checked={f.whatsappReply !== undefined} onChange={(e) => up({ whatsappReply: e.target.checked ? "" : undefined })} style={{ marginTop: 3 }} />
          <span><b>Instant WhatsApp reply</b> <span className="muted small">· a lead replied to within 5 minutes is far more likely to book a visit. The form asks if they want WhatsApp messages, and those who say yes get your approved template from your own WhatsApp Business number within seconds.</span></span>
        </label>
        {f.whatsappReply !== undefined ? (
          <div className="field" style={{ marginTop: 6, maxWidth: 340 }}>
            <label htmlFor="waTemplate">Template name (from WhatsApp Manager)</label>
            <input id="waTemplate" value={f.whatsappReply} onChange={(e) => up({ whatsappReply: e.target.value })} placeholder="e.g. lead_welcome" />
            <p className="muted small" style={{ marginTop: 4 }}>Needs your WhatsApp Business number connected (Integrations) and an approved template that uses {"{{1}}"} for the person&apos;s first name.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Ads Manager style settings for Facebook and Instagram. Optional: left alone, a campaign runs
 * with the defaults (lead form, Advantage+ audience, automatic placements, lowest cost).
 * Editable while the campaign is a draft or sent back; read-only afterwards.
 */
export function AdvancedSettings({ campaignId, initial, editable, property, texts, businessId, goal, metaOptions, hasVideo }: {
  campaignId: string; initial: Advanced | null; editable: boolean; property: boolean;
  /** What Meta will honour: quality leads need Topsqill's CRM dataset; housing ads can't choose age or gender. */
  metaOptions?: { qualityLeads: boolean; housing: boolean };
  /** A video ad: photo-only touch-ups don't apply. */
  hasVideo?: boolean;
  /** The campaign's goal: it picks what the ads do until the member chooses otherwise below. */
  goal?: string | null;
  /** The business the campaign is for (its leads are offered first for audiences). */
  businessId?: string | null;
  /** The ad's headlines and texts (each pair can run as its own version). */
  texts: { headlines: string[]; primaryTexts: string[] };
}) {
  const [hs, setHs] = useState<string[]>(texts.headlines.length ? texts.headlines : [""]);
  const [ts, setTs] = useState<string[]>(texts.primaryTexts.length ? texts.primaryTexts : [""]);
  const [textsDirty, setTextsDirty] = useState(false);
  const router = useRouter();
  const [a, setA] = useState<Advanced>(initial ?? {});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (p: Partial<Advanced>) => { setA((x) => ({ ...x, ...p })); setMsg(null); };

  const objective = a.objective ?? objectiveForGoal(goal);
  const manual = a.placements && a.placements !== "automatic" ? a.placements : null;
  const ownAudience = !!a.audiences?.include?.length;
  const narrowedSelf = (a.ageMin != null && a.ageMin !== 18 && a.ageMin !== 25) || (a.ageMax != null && a.ageMax < 65) || (a.genders != null && a.genders !== "all") || !!a.interests?.length;
  // With their own choices set it's off unless they tick it; otherwise it's on unless they untick it.
  const advantageOn = !ownAudience && (narrowedSelf ? a.advantageAudience === true : a.advantageAudience ?? true);
  const housing = !!metaOptions?.housing;
  // Meta's "find more people" takes ages and interests as suggestions but can't keep a gender.
  const genderLocked = !ownAudience && a.advantageAudience === true;
  const narrowed = useMemo(() => (a.ageMin != null && a.ageMin !== 18 && a.ageMin !== 25) || (a.ageMax != null && a.ageMax < 65) || (a.genders != null && a.genders !== "all") || !!a.interests?.length || !!a.audiences?.include?.length, [a]);


  async function save(next: Advanced) {
    setBusy(true); setMsg(null);
    try {
      if (textsDirty) {
        await clientApi(`/v1/campaigns/${campaignId}/creatives`, { method: "PATCH", body: {
          headlines: hs.map((x) => x.trim()).filter(Boolean), primaryTexts: ts.map((x) => x.trim()).filter(Boolean) } });
        setTextsDirty(false);
      }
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
  const actions = (defaults: boolean) => editable ? (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
      <button type="button" className="btn btn-ai" disabled={busy} onClick={() => save(a)}>{busy ? "Saving…" : defaults ? "Save settings" : "Save form"}</button>
      {defaults ? <button type="button" className="btn btn-o" disabled={busy} onClick={() => save({})}>Use recommended defaults</button> : null}
      {msg ? <span className={msg.ok ? "small" : "error"} role="status">{msg.text}</span> : null}
    </div>
  ) : null;
  return (
    <>
    <details className="card pad" style={{ marginBottom: 16 }} open={editable}>
      <summary style={{ cursor: "pointer", fontWeight: 800, fontSize: 16 }}>
        Enquiry form <span className="muted small" style={{ fontWeight: 400 }}>· the questions people fill in</span>
      </summary>
      {!editable ? <p className="muted small" style={{ marginTop: 8 }}>This was locked in when the campaign was sent for review.</p> : null}
      <fieldset disabled={off || busy} style={{ border: 0, padding: 0, margin: 0, marginTop: 12 }}>
        <LeadFormEditor form={a.form ?? {}} onChange={(form) => set({ form })} />
      </fieldset>
      {actions(false)}
    </details>
    <ForPlatforms any={["meta"]}>
    <div className="card pad" style={{ marginBottom: 16 }}>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontWeight: 400, margin: 0 }}>
        <input type="checkbox" style={{ marginTop: 3, flex: "none", width: "auto" }} checked={!!a.whatsappStatus} disabled={off || busy}
          onChange={(e) => save({ ...a, whatsappStatus: e.target.checked || undefined })} />
        <span>
          <b>Also show on WhatsApp Status</b>
          <span className="muted small" style={{ display: "block" }}>
            {objective === "leads"
              ? "Your Facebook and Instagram ads will open the ad's page with your enquiry form, not the form inside the app. You may get fewer enquiries for the same money."
              : "Shown with Instagram Stories. Upright pictures and videos work best."}
          </span>
        </span>
      </label>
      {a.whatsappStatus && objective === "leads" && a.form?.whatsappReply ? <p className="muted small" style={{ marginTop: 6 }}>The instant WhatsApp reply only works with the in-app form, so it won't be sent for these ads.</p> : null}
      {msg && !msg.ok ? <p className="error" role="status">{msg.text}</p> : null}
    </div>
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
          {objective === "awareness" ? (
            <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }} className="small">
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400 }}>
                <input type="checkbox" checked={!!a.frequencyCap} onChange={(e) => set({ frequencyCap: e.target.checked ? { times: 2, days: 7 } : undefined })} />
                Show it to each person at most
              </label>
              {a.frequencyCap ? (
                <>
                  <input type="number" min={1} max={90} value={a.frequencyCap.times} aria-label="Times" style={{ width: 60 }} onChange={(e) => set({ frequencyCap: { ...a.frequencyCap!, times: Number(e.target.value) || 1 } })} />
                  times every
                  <input type="number" min={1} max={90} value={a.frequencyCap.days} aria-label="Days" style={{ width: 60 }} onChange={(e) => set({ frequencyCap: { ...a.frequencyCap!, days: Number(e.target.value) || 1 } })} />
                  days
                </>
              ) : null}
            </div>
          ) : null}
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
            {metaOptions?.qualityLeads || a.optimizeFor === "quality_leads" ? <div>
              <h3 style={{ fontSize: 14, marginBottom: 8 }}>Find people who</h3>
              <Choice name="optimizeFor" value={a.optimizeFor ?? "leads"} onChange={(v) => set({ optimizeFor: v })} options={[
                ["leads", "Are likely to enquire"],
                ["quality_leads", "Are likely to follow through", metaOptions?.qualityLeads ? "Meta's quality-lead goal" : "not set up yet, so Meta finds people likely to enquire"],
              ]} />
            </div> : null}
          </div>
        ) : null}

        <div>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>Who should see them</h3>
          {housing ? <p className="muted small" style={{ marginBottom: 8 }}>Property ads run under Meta&apos;s housing rules: everyone aged 18 and over sees them, whatever their gender, and the area is at least 25 km around the property. So age and gender can&apos;t be chosen here, and places you leave out apply to Google ads only.</p> : null}
          {!housing ? <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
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
              <select id="genders" value={genderLocked ? "all" : a.genders ?? "all"} disabled={genderLocked} onChange={(e) => set({ genders: e.target.value as Advanced["genders"] })}>
                <option value="all">Everyone</option><option value="women">Women</option><option value="men">Men</option>
              </select>
            </div>
            {genderLocked ? <p className="muted small" style={{ margin: 0, flexBasis: "100%" }}>Gender stays open while Meta finds more people. Untick that below to choose one.</p> : null}
          </div> : null}

          {editable ? (
            <MetaSearch id="interest" label="Interests (optional, up to 10)" path="/v1/campaigns/targeting/interests" placeholder="e.g. baking, home loans, weddings"
              picked={a.interests ?? []} max={10} keyOf={(x) => String((x as { id: string }).id)}
              onChange={(v) => set({ interests: v.map((x: any) => ({ id: String(x.id), name: x.name })) })}
              describe={(h) => `${(h.path ?? []).slice(0, -1).join(" › ")}${h.audience ? ` · up to ${h.audience.toLocaleString("en-IN")} people` : ""}`} />
          ) : a.interests?.length ? <p className="small" style={{ marginTop: 10 }}><b>Interests:</b> {a.interests.map((i) => i.name).join(", ")}</p> : null}
          {editable ? (
            <MetaSearch id="language" label="Languages (optional)" path="/v1/campaigns/targeting/languages" placeholder="e.g. Hindi, Marathi, English"
              picked={a.languages ?? []} max={8} keyOf={(x) => String((x as { key: number }).key)}
              onChange={(v) => set({ languages: v.map((x: any) => ({ key: Number(x.key), name: x.name })) })} />
          ) : a.languages?.length ? <p className="small" style={{ marginTop: 6 }}><b>Languages:</b> {a.languages.map((l) => l.name).join(", ")}</p> : null}

          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8, fontWeight: 400 }}>
            <input type="checkbox" checked={advantageOn} disabled={ownAudience} onChange={(e) => set({ advantageAudience: e.target.checked, ...(e.target.checked ? { genders: undefined } : {}) })} style={{ marginTop: 3 }} />
            <span><b>Let Meta find more people like this</b> <span className="muted small">(Advantage+ audience){
              ownAudience ? " · off while ads show only to your own audience"
              : !narrowed ? (advantageOn ? " · recommended" : " · off")
              : advantageOn ? ` · on: your ages and interests are a starting point, and Meta may reach beyond them`
              : " · off, so your age, gender and interests are kept exactly"}</span></span>
          </label>
        </div>

        <AudiencePicker businessId={businessId} value={a.audiences ?? {}} editable={editable} property={property}
          onChange={(v) => set({ audiences: Object.keys(v).length ? v : undefined })} />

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

        <div>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>Ad text versions</h3>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400 }}>
            <input type="checkbox" checked={a.textVariants !== false} onChange={(e) => set({ textVariants: e.target.checked })} style={{ marginTop: 3 }} />
            <span><b>Test my text versions</b> <span className="muted small">· on by default: each headline and text pair runs as its own ad, Meta gives more of the budget to the one that works best, and with AI optimise on the weakest is paused once each has been seen 1,000 times</span></span>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 12, marginTop: 10 }}>
            {([["Headlines", hs, setHs, 60, "e.g. Fresh Black Forest cakes in Noida"], ["Main texts", ts, setTs, 400, "What the ad says above the photo"]] as const).map(([label, list, setList, max, ph]) => (
              <div key={label} className="field" style={{ margin: 0, display: "grid", gap: 6 }}>
                <label>{label} <span className="muted small">({list.length}/5{a.textVariants === false ? ", only the first runs while versions are off" : a.textVariants ? "" : ", the first 3 pairs run"})</span></label>
                {list.map((v, i) => (
                  <div key={i} style={{ display: "flex", gap: 6 }}>
                    {max > 100
                      ? <textarea rows={2} maxLength={max} value={v} aria-label={`${label} ${i + 1}`} placeholder={ph} style={{ flex: 1 }}
                          onChange={(e) => { setList(list.map((x, j) => (j === i ? e.target.value : x))); setTextsDirty(true); setMsg(null); }} />
                      : <input maxLength={max} value={v} aria-label={`${label} ${i + 1}`} placeholder={ph} style={{ flex: 1 }}
                          onChange={(e) => { setList(list.map((x, j) => (j === i ? e.target.value : x))); setTextsDirty(true); setMsg(null); }} />}
                    {list.length > 1 ? <button type="button" className="btn btn-g sm" aria-label={`Remove ${label} ${i + 1}`} onClick={() => { setList(list.filter((_, j) => j !== i)); setTextsDirty(true); }}>×</button> : null}
                  </div>
                ))}
                {list.length < 5 ? <button type="button" className="btn btn-o sm" style={{ justifySelf: "start" }} onClick={() => { setList([...list, ""]); setTextsDirty(true); }}>+ Add another</button> : null}
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 style={{ fontSize: 14, marginBottom: 4 }}>Meta AI touch-ups</h3>
          <p className="muted small" style={{ marginBottom: 8 }}>Meta can polish the ad for each person. It never adds or invents picture content here: AI backgrounds and image expansion are kept off so the ad shows only what&apos;s real.</p>
          <div style={{ display: "grid", gap: 6 }}>
            {ENH.filter(([k]) => !(hasVideo && (k === "touchups" || k === "animation"))).map(([k, label, hint]) => {
              const v = a.enhancements?.[k];
              return (
                <div key={k} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }} className="small">
                  <select aria-label={label} value={v === undefined ? "" : v ? "on" : "off"} style={{ minWidth: 130 }}
                    onChange={(e) => {
                      const next = { ...(a.enhancements ?? {}) };
                      if (e.target.value === "") delete next[k]; else next[k] = e.target.value === "on";
                      set({ enhancements: Object.keys(next).length ? next : undefined });
                    }}>
                    <option value="">Meta decides</option><option value="on">On</option><option value="off">Off</option>
                  </select>
                  <span><b>{label}</b>{hint ? <span className="muted"> · {hint}</span> : null}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>Budget and schedule</h3>
          <Choice name="budgetType" value={a.budgetType ?? "daily"} onChange={(v) => set({ budgetType: v, ...(v === "daily" ? { schedule: undefined } : {}) })} options={[
            ["daily", "Daily budget", "the same amount every day (recommended)"],
            ["lifetime", "Total budget", "Meta spends more on days that work better; lets you pick hours"],
          ]} />
          <div className="field" style={{ marginTop: 10, maxWidth: 220 }}>
            <label htmlFor="startDate">Start on (optional)</label>
            <input id="startDate" type="date" min={new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)} value={a.startDate ?? ""} onChange={(e) => set({ startDate: e.target.value || undefined })} />
            <span className="muted small">Empty: starts as soon as it&apos;s approved.</span>
          </div>
          {a.budgetType === "lifetime" ? (
            <div style={{ marginTop: 10 }}>
              <label style={{ display: "flex", gap: 8, fontWeight: 400 }} className="small">
                <input type="checkbox" checked={!!a.schedule} onChange={(e) => set({ schedule: e.target.checked ? { days: [1, 2, 3, 4, 5, 6, 0], fromHour: 9, toHour: 21 } : undefined })} />
                Only show the ads on certain days and hours
              </label>
              {a.schedule ? (
                <div style={{ marginTop: 8, display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {DAYS.map((d, i) => {
                      const on = a.schedule!.days.includes(i);
                      return <button key={d} type="button" className={on ? "chip on" : "chip"} style={{ height: 30 }} aria-pressed={on}
                        onClick={() => set({ schedule: { ...a.schedule!, days: on ? a.schedule!.days.filter((x) => x !== i) : [...a.schedule!.days, i] } })}>{d}</button>;
                    })}
                  </div>
                  <div className="small" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    From
                    <select aria-label="From" value={a.schedule.fromHour} onChange={(e) => set({ schedule: { ...a.schedule!, fromHour: Number(e.target.value) } })}>
                      {HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                    to
                    <select aria-label="To" value={a.schedule.toHour} onChange={(e) => set({ schedule: { ...a.schedule!, toHour: Number(e.target.value) } })}>
                      {HOURS.slice(1).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                    <span className="muted">India time</span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </fieldset>

      {actions(true)}
    </details>
    </ForPlatforms>
    </>
  );
}
