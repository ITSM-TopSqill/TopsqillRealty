"use client";

import { useState } from "react";

/** For buyer accounts: opens My Business, listings and Post to social on the same account. */
export function BecomeSeller() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function go() {
    if (!confirm("Become a seller? You keep your account, messages and requirements, and get My Business. You can't change back to a buyer account.")) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/become-seller", { method: "POST" });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? "That didn't work. Please try again.");
      // A full load, so every menu picks up the new account type.
      window.location.href = "/my-business";
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <div>
      <button type="button" className="btn btn-o sm" disabled={busy} onClick={go}>{busy ? "Changing…" : "Become a seller"}</button>
      {error ? <p className="small error" role="alert" style={{ margin: "6px 0 0" }}>{error}</p> : null}
    </div>
  );
}
