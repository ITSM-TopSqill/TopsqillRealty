import { LegalPage } from "@/components/LegalPage";

export const metadata = { title: "Terms, payments and refunds", description: "The rules for using Topsqill.ai, the ad wallet, and refunds." };

export default function Terms() {
  return (
    <LegalPage title="Terms, payments and refunds" updated="31 December 2026">
      <h2>Using Topsqill.ai</h2>
      <ul>
        <li>Post only properties, products and services you own or are authorised to market, with true details, real photos you have the right to use, and a valid RERA number for property where the law requires one.</li>
        <li>No misleading prices, fake listings, spam, or contact details in places meant for property information.</li>
        <li>Our team reviews listings and ad campaigns and may decline, edit or remove anything that breaks these rules or the law.</li>
      </ul>
      <h2>Ad campaigns</h2>
      <ul>
        <li>When you run ads through Topsqill, we place them on Topsqill&apos;s own Meta (Facebook, Instagram), Google (Search, YouTube) and LinkedIn accounts on your behalf, using your listing and the ad text you approve. Your Facebook, Instagram, Google and YouTube ads may run in ad accounts Topsqill sets up and manages for your business; ask us for your account number at any time.</li>
        <li>If you choose your own Facebook Page for ads, you confirm you may advertise on its behalf. Ads then show under its name.</li>
        <li>Each campaign is reviewed before it goes live. Meta, Google and LinkedIn may also decline or limit ads under their own policies.</li>
        <li>Results such as reach, clicks and leads depend on the platforms and the market; forecasts are estimates, not guarantees.</li>
        <li>For YouTube ads, Topsqill may upload a video you provide to Topsqill&apos;s YouTube channel as an unlisted video, using YouTube API Services. You confirm you have the rights to that video. By using this feature you agree to be bound by the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube Terms of Service</a>; see our <a href="/privacy">privacy policy</a> and the <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a>.</li>
      </ul>
      <h2>Posting to your own accounts</h2>
      <ul>
        <li>You can connect your own Facebook Page, Instagram or YouTube channel and post to it from Topsqill. Post only what you have the rights to, and follow each service&apos;s rules.</li>
        <li>Posting to YouTube uses YouTube API Services. By using it you agree to be bound by the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube Terms of Service</a>.</li>
      </ul>
      <h2>The ad wallet</h2>
      <ul>
        <li>You add money to a prepaid wallet through Razorpay. GST is charged on each top-up and shown on your invoice.</li>
        <li>When you send a campaign for review, its budget (plus any service fee shown before you confirm) is set aside from your wallet.</li>
        <li>You are charged only for what the ads actually spend, plus that fee. Spend is updated every few hours.</li>
        <li>Unspent money returns to your wallet when a campaign ends, is taken back before review, or isn&apos;t approved. Platforms can report the last spend up to three days late; that amount is then taken from your wallet.</li>
      </ul>
      <h2>Refunds</h2>
      <ul>
        <li>You can ask for unused wallet money to be refunded at any time by messaging the Topsqill team from your account. Refunds go back to the original payment method, usually within 7 working days of approval.</li>
        <li>Money already spent on ads that ran can&apos;t be refunded.</li>
        <li>If a payment was taken but didn&apos;t reach your wallet, it is added automatically within a few minutes; if not, contact us with the payment reference and we will fix it.</li>
        <li>The full rules are in our <a href="/refund">refund and cancellation policy</a>.</li>
      </ul>
      <h2>Liability</h2>
      <p>Topsqill connects people; deals are between buyers, sellers and agents. Check every property, its papers and its seller yourself before paying anything.</p>
    </LegalPage>
  );
}
