import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { NewBusiness, type ExistingBusiness } from "@/components/NewBusiness";
import { isSeller } from "@/lib/roles";

export const metadata = { title: "Edit business" };
export const dynamic = "force-dynamic";

export default async function EditBusinessPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user, token] = await Promise.all([params, getUser(), getToken()]);
  if (!user) redirect(`/signin?next=/my-business/${id}/edit`);
  if (!isSeller(user)) redirect("/");
  const business = await api<ExistingBusiness & { isOwner: boolean }>(`/v1/business/${id}`, { token }).catch(() => null);
  if (!business?.isOwner) notFound();
  return (
    <Shell user={user} current="/my-business">
      <Link href={`/my-business/${id}`} className="small muted">← {business.name}</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0 16px" }}>Edit business</h1>
      <NewBusiness business={business} />
    </Shell>
  );
}
