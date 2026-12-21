import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { NewBusiness } from "@/components/NewBusiness";
import { isSeller } from "@/lib/roles";

export const metadata = { title: "New business" };
export const dynamic = "force-dynamic";

export default async function NewBusinessPage() {
  const user = await getUser();
  if (!user) redirect("/signin?next=/business/new");
  if (!isSeller(user)) redirect("/");

  return (
    <Shell user={user} current="/my-business">
      <Link href="/my-business" className="small muted">← My Business</Link>
      <h1 style={{ fontSize: 28, margin: "6px 0 4px" }}>Set up a business</h1>
      <p className="muted" style={{ marginBottom: 18, maxWidth: "70ch", fontSize: 14 }}>
        Create your business page for anything other than real estate. It takes about two minutes, and you can change everything later.
      </p>
      <NewBusiness />
    </Shell>
  );
}
