import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { companyInfo, inr } from "@/lib/company";

export const metadata = { title: "Pricing", description: "Topsqill is free to join. Ads are prepaid: you pay what the ads spend." };

export default async function Pricing() {
  const { pricing: p } = await companyInfo();
  return (
    <LegalPage title="Pricing" updated="15 December 2026">
      <h2>Free</h2>
      <ul>
        <li>Joining Topsqill, your business profile and listings</li>
        <li>The lead CRM, lead scoring, and the lead API for portals and tools</li>
        <li>Messages, Market Intelligence and Build with AI planning</li>
      </ul>

      <h2>Ads: prepaid, pay for what runs</h2>
      <p>Topsqill runs your ads on its own Facebook, Instagram, LinkedIn, Google Search and YouTube accounts, so you don&apos;t need an ad account of your own.</p>
      <ul>
        <li><b>Wallet top-up:</b> from {inr(p.minTopupInr)}, plus {p.gstPct}% GST (shown on your invoice).</li>
        <li><b>Smallest campaign:</b> {inr(p.minCampaignInr)} in total.</li>
        <li><b>You pay what the ads actually spend</b>{p.feePct ? <>, plus a {p.feePct}% Topsqill service fee on that spend</> : <>. Topsqill currently charges <b>no service fee</b> on top</>}. Anything unspent returns to your wallet.</li>
      </ul>

      <h2>Each platform&apos;s daily minimum</h2>
      <table className="small" style={{ borderCollapse: "collapse", width: "100%", maxWidth: 480 }}>
        <tbody>
          {([["Facebook and Instagram", p.dailyMinInr.meta], ["Google Search", p.dailyMinInr.google], ["YouTube", p.dailyMinInr.youtube], ["LinkedIn", p.dailyMinInr.linkedin]] as const).map(([name, v]) => (
            <tr key={name} style={{ borderBottom: "1px solid var(--line, #e5e7eb)" }}>
              <td style={{ padding: "6px 0" }}>{name}</td><td style={{ padding: "6px 0", textAlign: "right" }}>{inr(v)} a day</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">A campaign on several platforms shares its budget between them. Each platform&apos;s share must meet its minimum; the campaign page tells you before you send it.</p>

      <p>Questions? <Link href="/contact">Contact us</Link>. Refunds: see the <Link href="/refund">refund and cancellation policy</Link>.</p>
    </LegalPage>
  );
}
