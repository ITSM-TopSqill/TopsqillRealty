"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { refreshPages } from "@/lib/refresh";

/**
 * Deletes one thing the member made, after a plain-words confirmation of what goes with it.
 * Then goes to `redirectTo` (the item's own page no longer exists) or refreshes the current one.
 */
export function DeleteButton({ path, what, warning, redirectTo, refresh = [], label = "🗑️ Delete", small = true }: {
  /** API path to send DELETE to, e.g. /v1/jobs/123 */
  path: string;
  /** "this job", "Test Pastry Co" */
  what: string;
  /** What else disappears with it. */
  warning?: string;
  redirectTo?: string;
  refresh?: string[];
  label?: string;
  small?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    if (!confirm(`Delete ${what}? ${warning ? `${warning} ` : ""}This can't be undone.`)) return;
    setBusy(true); setError("");
    try {
      await clientApi(path, { method: "DELETE" });
      await refreshPages(refresh).catch(() => null);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <span className="row" style={{ gap: 6, display: "inline-flex" }}>
      <button type="button" className={`btn btn-g${small ? " sm" : ""}`} style={{ color: "#C0362C" }} onClick={run} disabled={busy}>
        {busy ? "Deleting…" : label}
      </button>
      {error ? <span className="error small" role="alert">{error}</span> : null}
    </span>
  );
}
