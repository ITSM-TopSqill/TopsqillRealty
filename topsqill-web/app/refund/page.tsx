import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { companyInfo, inr } from "@/lib/company";

export const metadata = { title: "Refund and cancellation policy", description: "How Topsqill refunds unused ad wallet money, and how campaigns are cancelled." };

export default async function Refund() {
  const { company: c, pricing: p } = await companyInfo();
  return (
    <LegalPage title="Refund and cancellation policy" updated="15 December 2026">
      <p>This policy covers money you add to your Topsqill ad wallet and the ad campaigns you run with it. Joining Topsqill, posting listings and using the CRM are free, so there is nothing to refund for those.</p>

      <h2>Your ad wallet</h2>
      <ul>
        <li>You add money to a prepaid wallet through Razorpay (UPI, cards, net banking). The smallest top-up is {inr(p.minTopupInr)}, plus {p.gstPct}% GST, shown on your invoice.</li>
        <li>Wallet money is used only for your ad campaigns. It can&apos;t be transferred to another account or withdrawn as cash, except as a refund below.</li>
      </ul>

      <h2>Refunds of unused wallet money</h2>
      <ul>
        <li>You can ask for your unused wallet balance to be refunded at any time. Money set aside for a campaign that is still running is refunded once that campaign ends.</li>
        <li>Refunds go back to the original payment method within 7 working days of our approval. Your bank may take a few more days to show it.</li>
        <li>The GST on the refunded amount is refunded with it.</li>
        <li>Money already spent on ads that ran (shown on your campaign page and wallet history) can&apos;t be refunded, because it has been paid to the ad platforms.</li>
      </ul>

      <h2>Cancelling a campaign</h2>
      <ul>
        <li><b>Before it&apos;s approved:</b> take it back from review and the full amount set aside returns to your wallet at once.</li>
        <li><b>If our team doesn&apos;t approve it:</b> the full amount returns to your wallet.</li>
        <li><b>While it runs:</b> you can pause or end it any time on its campaign page. You pay only for what the ads spent{p.feePct ? `, plus Topsqill's ${p.feePct}% fee on that spend` : ""}; the rest returns to your wallet when it ends.</li>
        <li>Ad platforms can report the last spend up to three days late. That amount is then taken from your wallet, and anything left over is returned.</li>
      </ul>

      <h2>Failed or duplicate payments</h2>
      <p>If money was taken from your account but didn&apos;t reach your wallet, it is added automatically within a few minutes. If it isn&apos;t, or you were charged twice, contact us with the Razorpay payment reference and we will add it to your wallet or refund it within 7 working days.</p>

      <h2>Delivery of services</h2>
      <p>Topsqill is an online service. Wallet money is available as soon as the payment succeeds, and campaigns go live on the ad platforms after review. Nothing is shipped physically.</p>

      <h2>How to ask for a refund</h2>
      <p>
        Message the Topsqill team from your account{c.email ? <>, or email <a href={`mailto:${c.email}`}>{c.email}</a></> : ""}, with your registered phone or email and the amount.
        See <Link href="/contact">Contact us</Link> for all the ways to reach us.
      </p>
    </LegalPage>
  );
}
