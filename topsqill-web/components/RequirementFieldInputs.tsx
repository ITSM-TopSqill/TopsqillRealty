"use client";

/** The questions for one type of business, drawn from the server's list of fields. */
export type ReqField = {
  key: string; label: string; type: "text" | "textarea" | "number" | "select" | "multi" | "date";
  required?: boolean; options?: string[]; placeholder?: string;
};

export const EXPIRY_CHOICES = [7, 15, 30, 45, 60, 90, 180];

export function RequirementFieldInputs({ fields, values, onChange }: {
  fields: ReqField[]; values: Record<string, string>; onChange: (key: string, value: string) => void;
}) {
  const wide = (f: ReqField) => f.type === "textarea" || f.type === "multi" || f.key === "need";
  return (
    <div className="bf-grid">
      {fields.map((f) => {
        const id = `rf-${f.key}`, value = values[f.key] ?? "";
        const label = `${f.label}${f.required ? " *" : ""}`;
        if (f.type === "multi") {
          const picked = value ? value.split(", ") : [];
          return (
            <div className="field" key={f.key} style={{ gridColumn: "1 / -1" }} role="group" aria-label={f.label}>
              <label>{label}</label>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {f.options!.map((o) => (
                  <button key={o} type="button" className={`chip${picked.includes(o) ? " on" : ""}`} aria-pressed={picked.includes(o)}
                    onClick={() => onChange(f.key, (picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o]).join(", "))}>{o}</button>
                ))}
              </div>
            </div>
          );
        }
        return (
          <div className="field" key={f.key} style={wide(f) ? { gridColumn: "1 / -1" } : undefined}>
            <label htmlFor={id}>{label}</label>
            {f.type === "select" ? (
              <select id={id} value={value} onChange={(e) => onChange(f.key, e.target.value)}>
                <option value="">No preference</option>
                {f.options!.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : f.type === "textarea" ? (
              <textarea id={id} rows={3} value={value} maxLength={1000} placeholder={f.placeholder} onChange={(e) => onChange(f.key, e.target.value)} />
            ) : (
              <input id={id} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} min={f.type === "number" ? 0 : undefined}
                value={value} maxLength={160} placeholder={f.placeholder} onChange={(e) => onChange(f.key, e.target.value)} />
            )}
          </div>
        );
      })}
    </div>
  );
}
