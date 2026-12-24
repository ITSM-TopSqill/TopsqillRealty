"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";

/** Opens an expired requirement again for another stretch. */
export function RenewButton({ path }: { path: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <>
      <button type="button" className="btn btn-ai sm" disabled={busy} onClick={async () => {
        setBusy(true); setErr("");
        try { await clientApi(path, { method: "PATCH", body: { renew: true } }); router.refresh(); }
        catch (e) { setErr((e as Error).message); }
        finally { setBusy(false); }
      }}>{busy ? "Renewing…" : "↻ Renew"}</button>
      {err ? <span className="error small">{err}</span> : null}
    </>
  );
}
