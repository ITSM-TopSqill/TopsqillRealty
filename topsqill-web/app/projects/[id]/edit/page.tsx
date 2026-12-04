import { notFound, redirect } from "next/navigation";
import { api } from "@/lib/api";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { EditProjectForm } from "@/components/EditProjectForm";
import type { Project } from "@/lib/types";

export const metadata = { title: "Edit project" };
export const dynamic = "force-dynamic";

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, getUser()]);
  if (!user) redirect(`/signin?next=/projects/${id}/edit`);
  const project = await api<Project>(`/v1/ai/projects/${id}`).catch(() => null);
  if (!project || project.ownerId !== user.id) notFound();
  return (
    <Shell user={user} current="/listings">
      <h1 style={{ fontSize: 26, marginBottom: 6 }}>Edit project</h1>
      <p className="muted small" style={{ marginBottom: 16 }}>
        Correct anything the import got wrong. Listings already published from this project keep their own details; edit those separately.
      </p>
      <EditProjectForm project={project} />
    </Shell>
  );
}
