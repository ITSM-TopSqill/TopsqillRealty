"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api";

export type SectorTypes = { id: string; label: string; types: { name: string; industryId: string }[] };

/** Sectors and their business types, from the API. Empty while loading, or if the API can't give them. */
export function useSectorTypes() {
  const [sectors, setSectors] = useState<SectorTypes[]>([]);
  useEffect(() => {
    clientApi<SectorTypes[]>("/v1/auth/business-types")
      .then((s) => setSectors(Array.isArray(s) ? s : [])).catch(() => setSectors([]));
  }, []);
  return sectors;
}

/** Business sector, then the business types that belong to it. */
export function SectorTypeFields({ sectors, sector, type, onChange }: {
  sectors: SectorTypes[]; sector: string; type: string; onChange: (sector: string, type: string) => void;
}) {
  const types = sectors.find((s) => s.id === sector)?.types ?? [];
  return (
    <>
      <div className="field">
        <label htmlFor="business-sector">Business sector</label>
        <select id="business-sector" value={sector} onChange={(e) => onChange(e.target.value, "")}>
          <option value="">Select your sector</option>
          {sectors.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="business-type">Business type</label>
        <select id="business-type" value={type} disabled={!sector} onChange={(e) => onChange(sector, e.target.value)}>
          <option value="">{sector ? "Select your business type" : "Pick a sector first"}</option>
          {types.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
      </div>
    </>
  );
}
