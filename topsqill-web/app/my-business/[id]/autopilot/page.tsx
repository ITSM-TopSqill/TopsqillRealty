import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { AutopilotJourney } from "@/components/AutopilotJourney";
import { AutopilotMedia } from "@/components/AutopilotMedia";

export const metadata = { title: "Autopilot" };
export const dynamic = "force-dynamic";

export default async function AutopilotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  if (!user) redirect(`/signin?next=/my-business/${id}/autopilot`);
  return (
    <Shell user={user} current="/my-business">
      <Link href={`/my-business/${id}?tab=campaigns`} className="small muted">← Back to the business</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>🤖 Autopilot</h1>
      <p className="muted small" style={{ marginBottom: 16, maxWidth: "70ch" }}>
        Every step autopilot goes through, from researching your rivals to bringing enquiries, where it is right now and what each step
        produced. Click a step to see its details. This page refreshes itself every minute.
      </p>
      <AutopilotJourney businessId={id} />
      <div style={{ marginTop: 18 }}><AutopilotMedia businessId={id} /></div>
    </Shell>
  );
}
