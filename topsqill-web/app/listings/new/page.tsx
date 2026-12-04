import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { NewListingForm } from "@/components/NewListingForm";

export const metadata = { title: "Add a listing" };
export const dynamic = "force-dynamic";

export default async function NewListingPage({ searchParams }: { searchParams: Promise<{ business?: string }> }) {
  const [user, { business }] = await Promise.all([getUser(), searchParams]);
  if (!user) redirect("/signin");
  return (
    <Shell user={user} current="/my-business">
      <h1 style={{ fontSize: 26, marginBottom: 6 }}>Add a property</h1>
      <p className="muted small" style={{ marginBottom: 16 }}>
        Describe the property in one line and let AI fill in the rest, or type the details yourself.
      </p>
      {/* Listed under that real estate business (or the member's first one when none is given). */}
      <NewListingForm defaultCity={user.city ?? "Gurgaon"} businessId={business} />
    </Shell>
  );
}
