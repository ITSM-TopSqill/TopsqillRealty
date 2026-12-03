"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";

/** Pause/activate a business, or pause/reopen/close a job - posts the change and refreshes the page. */
export function StatusToggle({ path, method = "POST", options, current, size = "sm" }: {
  path: string; method?: "POST" | "PATCH"; current: string; size?: "sm" | "md";
  options: { value: string; label: string; confirm?: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function set(value: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setError("");
    try {
      await clientApi(path, { method, body: { status: value } });
      router.refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {options.filter((o) => o.value !== current).map((o) => (
        <button key={o.value} type="button" className={`btn btn-o ${size === "sm" ? "sm" : ""}`} disabled={busy} onClick={() => set(o.value, o.confirm)}>
          {busy ? "Saving…" : o.label}
        </button>
      ))}
      {error ? <span className="error small" role="alert">{error}</span> : null}
    </span>
  );
}
