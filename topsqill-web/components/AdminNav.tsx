"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Line icons, so the menu looks the same on every device. */
const ICONS = {
  overview: "M4 13h6V4H4zm10 7h6V4h-6zM4 20h6v-3H4z",
  listings: "M4 11 12 4l8 7M6 10v10h12V10",
  approvals: "M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.500 7-10V6zM9 12l2 2 4-4",
  campaigns: "M4 10v4h3l8 4V6l-8 4zM18 9a4 4 0 0 1 0 6",
  wallet: "M4 7h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h11M16 13h.01",
  accounts: "M4 21V8l8-5 8 5v13M9 21v-6h6v6M9 11h.01M15 11h.01",
  moderation: "M6 21V4h11l-2 4 2 4H6",
  members: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-6 9a6 6 0 0 1 12 0M16 5.500a3 3 0 0 1 0 5.500M18 14.500a6 6 0 0 1 3 5.500",
  whatsapp: "M4 20l1.500-4.500A8 8 0 1 1 8.500 18.500zM8.500 11h7M8.500 14h4",
  ai: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
  connectors: "M9 3v5m6-5v5M6 8h12v3a6 6 0 0 1-12 0zm6 9v4",
  audit: "M6 3h9l4 4v14H6zM9 11h7M9 15h7",
} as const;

const NAV: { href: string; label: string; icon: keyof typeof ICONS }[] = [
  { href: "/admin", label: "Overview", icon: "overview" },
  { href: "/admin/whatsapp", label: "WhatsApp inbox", icon: "whatsapp" },
  { href: "/admin/listings", label: "Listing reviews", icon: "listings" },
  { href: "/admin/approvals", label: "KYC & RERA", icon: "approvals" },
  { href: "/admin/campaigns", label: "Campaign reviews", icon: "campaigns" },
  { href: "/admin/ads", label: "Ads & wallets", icon: "wallet" },
  { href: "/admin/ad-accounts", label: "Ad accounts", icon: "accounts" },
  { href: "/admin/moderation", label: "Moderation", icon: "moderation" },
  { href: "/admin/members", label: "Members", icon: "members" },
  { href: "/admin/ai", label: "AI", icon: "ai" },
  { href: "/admin/connectors", label: "Connectors", icon: "connectors" },
  { href: "/admin/audit", label: "Audit log", icon: "audit" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav className="adm-nav" aria-label="Admin">
      {NAV.map((n) => {
        const on = n.href === "/admin" ? path === n.href : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[n.icon]} /></svg>
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
