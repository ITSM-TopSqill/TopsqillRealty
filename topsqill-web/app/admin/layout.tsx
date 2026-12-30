import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, getToken } from "@/lib/session";
import { api } from "@/lib/api";
import { AdminNav } from "@/components/AdminNav";
import "./admin.css";

export const metadata = { title: "Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * The admin console has its own layout: its own sidebar, no member navigation.
 * Access is checked here, so every page under /admin is protected by default.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [user, token] = await Promise.all([getUser(), getToken()]);
  if (!user) redirect("/signin");

  // The API is the authority: if it refuses, this member is not an admin.
  const allowed = await api("/v1/admin/overview", { token }).then(() => true).catch(() => false);
  if (!allowed) {
    return (
      <main className="wrap" style={{ display: "grid", placeItems: "center", minHeight: "70vh", textAlign: "center" }}>
        <div>
          <h1 style={{ fontSize: 28 }}>Admins only</h1>
          <p className="muted" style={{ margin: "8px 0 18px" }}>This area is limited to the Topsqill.ai team.</p>
          <Link href="/" className="btn btn-ai">Back to Topsqill.ai</Link>
        </div>
      </main>
    );
  }

  return (
    <div className="adm">
      <aside className="adm-side">
        <Link href="/" className="adm-brand">
          <span className="logo-mark">t</span>
          <span><b>Topsqill.ai</b><small>Admin console</small></span>
        </Link>
        <AdminNav />
        <Link href="/" className="adm-back">← Back to the app</Link>
      </aside>
      <main className="adm-main">{children}</main>
    </div>
  );
}
