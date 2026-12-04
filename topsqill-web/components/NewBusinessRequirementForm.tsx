"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { CITIES } from "@/lib/options";
import type { PublicBusinessRequirement } from "@/lib/types";

type FieldDef = { key: string; label: string; type: "text" | "textarea" | "number" | "select" | "date"; required?: boolean; options?: string[]; placeholder?: string };
type RequirementFields = { fieldGroup: string; fields: FieldDef[] };

const TIMELINES = ["Immediately", "Within 1 month", "1 to 3 months", "3 to 6 months", "Just exploring"];

/** "A caterer for a 200-guest wedding in Pune by March" becomes a requirement the sector's own top businesses get notified about. */
export function NewBusinessRequirementForm({ sector, sectorLabel, existing }: {
  sector: string; sectorLabel: string;
  /** Editing this requirement instead of posting a new one. */
  existing?: PublicBusinessRequirement;
}) {
  const router = useRouter();
  const [schema, setSchema] = useState<RequirementFields | null>(null);
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(existing?.fields ?? {}).map(([k, v]) => [k, v == null ? "" : String(v)])),
  );
  const [city, setCity] = useState(existing?.city ?? "");
  const [minBudgetInr, setMinBudgetInr] = useState(existing?.minBudgetInr ? String(existing.minBudgetInr) : "");
  const [maxBudgetInr, setMaxBudgetInr] = useState(existing?.maxBudgetInr ? String(existing.maxBudgetInr) : "");
  const [timeline, setTimeline] = useState(existing?.timeline ?? "1 to 3 months");
  const [note, setNote] = useState(existing?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    clientApi<RequirementFields>(`/v1/business/requirements/sector-fields?sector=${sector}`).then(setSchema).catch(() => setSchema(null));
  }, [sector]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (Number(minBudgetInr) && Number(maxBudgetInr) && Number(minBudgetInr) > Number(maxBudgetInr)) {
      setError("The minimum budget is higher than the maximum."); return;
    }
    setBusy(true); setError("");
    try {
      if (existing) {
        // Sent as-is, blanks included, so clearing a field clears it.
        await clientApi(`/v1/business/requirements/${existing.id}`, {
          method: "PATCH",
          body: { fields: values, city, minBudgetInr: Number(minBudgetInr) || 0, maxBudgetInr: Number(maxBudgetInr) || 0, timeline, note },
        });
      } else {
        await clientApi("/v1/business/requirements", {
          method: "POST",
          body: {
            sector, fields: values, city: city || undefined,
            minBudgetInr: Number(minBudgetInr) || undefined, maxBudgetInr: Number(maxBudgetInr) || undefined,
            timeline, note: note.trim() || undefined,
          },
        });
      }
      router.push(`/requirements?sector=${sector}`);
      router.refresh();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  if (!schema) return <div className="card pad small muted">Loading…</div>;

  return (
    <form className="card pad" onSubmit={submit}>
      <p className="small muted" style={{ marginBottom: 12 }}>
        {existing ? <>Editing your <b>{sectorLabel}</b> requirement.</> : <>Posting in <b>{sectorLabel}</b>. The sector&apos;s own top businesses will be notified.</>}
      </p>
      <div className="col" style={{ gap: 12 }}>
        {schema.fields.map((f) => (
          <div className="field" key={f.key}>
            <label htmlFor={`req-${f.key}`}>{f.label}{f.required ? " *" : ""}</label>
            {f.type === "select" ? (
              <select id={`req-${f.key}`} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
                <option value="">Pick one…</option>
                {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : f.type === "textarea" ? (
              <textarea id={`req-${f.key}`} rows={3} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} placeholder={f.placeholder} />
            ) : (
              <input id={`req-${f.key}`} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                value={values[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
            )}
          </div>
        ))}

        <div className="field"><label htmlFor="req-city">City</label>
          <input id="req-city" list="req-cities" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Pune" />
          <datalist id="req-cities">{CITIES.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div className="g2" style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div className="field"><label htmlFor="req-min">Minimum budget (₹, optional)</label>
            <input id="req-min" type="number" min={0} value={minBudgetInr} onChange={(e) => setMinBudgetInr(e.target.value)} />
          </div>
          <div className="field"><label htmlFor="req-max">Maximum budget (₹, optional)</label>
            <input id="req-max" type="number" min={0} value={maxBudgetInr} onChange={(e) => setMaxBudgetInr(e.target.value)} />
          </div>
        </div>
        <div className="field"><label htmlFor="req-timeline">When</label>
          <select id="req-timeline" value={timeline} onChange={(e) => setTimeline(e.target.value)}>{TIMELINES.map((t) => <option key={t}>{t}</option>)}</select>
        </div>
        <div className="field"><label htmlFor="req-note">Anything else</label>
          <textarea id="req-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </div>
      </div>
      {error ? <p className="error" style={{ marginTop: 12 }}>{error}</p> : null}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
        <button className="btn btn-ai" disabled={busy}>{busy ? "Saving…" : existing ? "Save changes" : "Post requirement"}</button>
      </div>
    </form>
  );
}
