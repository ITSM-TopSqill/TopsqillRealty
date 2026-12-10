import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { AutopilotJourney } from "@/components/AutopilotJourney";
import { AutopilotMedia } from "@/components/AutopilotMedia";
import { AutopilotSwitch } from "@/components/AutopilotSwitch";

export const metadata = { title: "Build with AI" };
export const dynamic = "force-dynamic";

export default async function AutopilotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  if (!user) redirect(`/signin?next=/my-business/${id}/autopilot`);
  return (
    <Shell user={user} current="/my-business">
      <Link href={`/my-business/${id}?tab=campaigns`} className="small muted">← Back to the business</Link>
      <h1 style={{ fontSize: 26, margin: "6px 0" }}>🤖 Build with AI</h1>
      <p className="muted small" style={{ marginBottom: 16, maxWidth: "70ch" }}>
        One click builds and launches a campaign in one go: researching your rivals, picking the strategy, writing the ads, setting the
        money aside and launching. Only a review can make it wait. Once launched, each campaign optimises itself every hour; its
        changes and results are on its own campaign page. Click a step to see its details.
      </p>
      <div style={{ marginBottom: 18 }}><AutopilotSwitch businessId={id} onStepsPage /></div>
      <AutopilotJourney businessId={id} />
      <div style={{ marginTop: 18 }}><AutopilotMedia businessId={id} /></div>
    </Shell>
  );
}
