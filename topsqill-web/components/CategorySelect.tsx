"use client";

import { useRouter } from "next/navigation";

/** A compact dropdown instead of a wall of chips - jumps straight to that category, clearing any category-specific filters. */
export function CategorySelect({ value, options }: { value: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  return (
    <select
      value={value}
      onChange={(e) => router.push(e.target.value === "all" ? "/listings" : `/listings?category=${e.target.value}`)}
      style={{ width: "100%" }}
      aria-label="Category"
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
