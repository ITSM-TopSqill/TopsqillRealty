import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser, getToken } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { NewBusinessRequirementForm } from "@/components/NewBusinessRequirementForm";
import { SECTORS } from "@/lib/sectors";
import type { PublicBusinessRequirement } from "@/lib/types";

export const metadata = { title: "Edit requirement" };
export const dynamic = "force-dynamic";

/** Edit one of your own business requirements (any sector other than real estate). */
export default async function EditBusinessRequirementPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user, token] = await Promise.all([params, getUser(), getToken()]);
  if (!user) redirect(`/signin?next=/requirements/business/${id}/edit`);
  const mine = await api<{ items: PublicBusinessRequirement[] }>("/v1/business/requirements/mine", { token }).catch(() => ({ items: [] as PublicBusinessRequirement[] }));
  const req = mine.items.find((r) => r.id === id);
  if (!req) notFound();
  const sector = SECTORS.find((s) => s.id === req.sector);
  return (
    <Shell user={user} current="/requirements">
      <Link href={`/requirements?sector=${req.sector}`} className="small muted">← Back to requirements</Link>
      <h1 style={{ fontSize: 26, margin: "10px 0 16px" }}>Edit requirement</h1>
      <NewBusinessRequirementForm sector={req.sector} sectorLabel={sector?.label ?? req.sector} existing={req} />
    </Shell>
  );
}
