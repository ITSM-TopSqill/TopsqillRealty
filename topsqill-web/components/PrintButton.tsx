"use client";

import { useEffect } from "react";

/** "Download PDF": the browser's print dialog, where Save as PDF is an option. With auto, opens it once on load. */
export function PrintButton({ label = "⬇ Download PDF", auto = false, className = "btn btn-o sm" }: { label?: string; auto?: boolean; className?: string }) {
  useEffect(() => { if (auto) { const t = setTimeout(() => window.print(), 800); return () => clearTimeout(t); } }, [auto]);
  return <button type="button" className={`${className} no-print`} onClick={() => window.print()}>{label}</button>;
}
