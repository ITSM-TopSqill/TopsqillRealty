import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { companyInfo } from "@/lib/company";

export const metadata = { title: "Contact us", description: "How to reach the Topsqill team for help, payments and complaints." };

export default async function Contact() {
  const { company: c } = await companyInfo();
  return (
    <LegalPage title="Contact us" updated="15 December 2026">
      <p>We&apos;re here to help with your account, listings, leads, ad campaigns and payments.</p>

      <h2>Reach us</h2>
      <ul>
        <li><b>In the app:</b> signed-in members can message the Topsqill team from <Link href="/messages">Messages</Link>. This is the fastest way.</li>
        {c.email ? <li><b>Email:</b> <a href={`mailto:${c.email}`}>{c.email}</a></li> : null}
        {c.phone ? <li><b>Phone / WhatsApp:</b> <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{c.phone}</a></li> : null}
        {c.supportHours ? <li><b>Hours:</b> {c.supportHours}</li> : null}
      </ul>

      {c.address || c.gstin ? (
        <>
          <h2>Company</h2>
          <p>
            {c.name}
            {c.address ? <><br />{c.address.split("\n").map((l, i) => <span key={i}>{l}<br /></span>)}</> : null}
            {c.gstin ? <>GSTIN: {c.gstin}</> : null}
          </p>
        </>
      ) : null}

      <h2>Payments and refunds</h2>
      <p>For a failed payment, a wallet question or a refund, include your registered phone or email and the Razorpay payment reference. See our <Link href="/refund">refund and cancellation policy</Link>.</p>

      <h2>Complaints (grievance officer)</h2>
      <p>
        If something on Topsqill breaks the law or our <Link href="/terms">terms</Link>, or you&apos;re unhappy with how we handled a request, write to
        {c.grievanceName ? <> our grievance officer, <b>{c.grievanceName}</b>,</> : " our grievance officer"}
        {c.email ? <> at <a href={`mailto:${c.email}`}>{c.email}</a></> : " through the app"}. We acknowledge complaints within 24 hours and resolve them within 15 days.
      </p>
    </LegalPage>
  );
}
