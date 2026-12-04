"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import type { Project } from "@/lib/types";

const TEXT: { key: "name" | "builder" | "city" | "locality" | "reraNumber" | "status" | "possession"; label: string; max: number; required?: boolean }[] = [
  { key: "name", label: "Project name", max: 160, required: true },
  { key: "builder", label: "Builder", max: 160 },
  { key: "city", label: "City", max: 80, required: true },
  { key: "locality", label: "Locality", max: 120, required: true },
  { key: "reraNumber", label: "RERA number", max: 64 },
  { key: "status", label: "Status", max: 24, required: true },
  { key: "possession", label: "Possession", max: 32 },
];

const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);

/** The project's own words and facts, editable after an import. */
export function EditProjectForm({ project }: { project: Project }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(TEXT.map((f) => [f.key, String(project[f.key] ?? "")])),
  );
  const [summary, setSummary] = useState(project.summary ?? "");
  const [amenities, setAmenities] = useState(project.amenities.join("\n"));
  const [usps, setUsps] = useState(project.usps.join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const missing = TEXT.find((f) => f.required && !values[f.key].trim());
    if (missing) { setError(`${missing.label} can't be empty.`); return; }
    setBusy(true); setError("");
    try {
      await clientApi(`/v1/ai/projects/${project.id}`, {
        method: "PATCH",
        body: { ...values, summary, amenities: lines(amenities), usps: lines(usps) },
      });
      router.push(`/projects/${project.id}`);
      router.refresh();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form className="card pad col" style={{ gap: 12 }} onSubmit={save}>
      <div className="g2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
        {TEXT.map((f) => (
          <div className="field" key={f.key} style={{ margin: 0 }}>
            <label htmlFor={`pj-${f.key}`}>{f.label}{f.required ? " *" : ""}</label>
            <input id={`pj-${f.key}`} value={values[f.key]} maxLength={f.max}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
          </div>
        ))}
      </div>
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor="pj-summary">About the project</label>
        <textarea id="pj-summary" rows={5} maxLength={4000} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </div>
      <div className="g2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="pj-amenities">Amenities (one per line)</label>
          <textarea id="pj-amenities" rows={6} value={amenities} onChange={(e) => setAmenities(e.target.value)} />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="pj-usps">Highlights (one per line)</label>
          <textarea id="pj-usps" rows={6} value={usps} onChange={(e) => setUsps(e.target.value)} />
        </div>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
        <button type="button" className="btn btn-o" onClick={() => router.back()}>Cancel</button>
        <button className="btn btn-ai" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
      </div>
    </form>
  );
}
