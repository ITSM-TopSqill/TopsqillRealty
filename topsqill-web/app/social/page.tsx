import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { SocialPost } from "@/components/SocialPost";
import { isSeller } from "@/lib/roles";

export const metadata = { title: "Post to social" };
export const dynamic = "force-dynamic";

export default async function SocialPage() {
  const user = await getUser();
  if (!user) redirect("/signin?next=/social");
  if (!isSeller(user)) redirect("/");
  return (
    <Shell user={user} current="/my-business">
      <div style={{ maxWidth: 720, margin: "0 auto" }}>
        <p className="small" style={{ marginBottom: 6 }}><Link href="/my-business">← My Business</Link></p>
        <h1 style={{ fontSize: 26 }}>Post to social</h1>
        <p className="muted small" style={{ marginBottom: 16 }}>Share your photos or a video on your own Facebook Page and Instagram. It&apos;s a normal post, not an ad, so it costs nothing.</p>
        <SocialPost />
      </div>
    </Shell>
  );
}
