import type { NextConfig } from "next";

/**
 * Content security policy. The first part is enforced: no plugins, no <base> hijacking, the site can't be
 * framed (clickjacking) and forms only post back here. The full allow-list (which sites may serve scripts,
 * styles, images, video, frames and API calls) runs in report-only mode first: browsers log anything it
 * would have blocked without blocking it, so it can be checked on the live site before it's enforced.
 * Next.js puts small inline scripts on every page, hence 'unsafe-inline' for scripts; outside scripts are
 * limited to Razorpay checkout and Facebook's SDK (WhatsApp Business sign-up).
 */
const dev = process.env.NODE_ENV !== "production";
const CSP_ENFORCED = ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'", "report-uri /api/csp-report"].join("; ");
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com https://connect.facebook.net`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https://*.razorpay.com https://*.facebook.com https://*.facebook.net https://tiles.openfreemap.org${dev ? " ws: http://localhost:*" : ""}`,
  "frame-src https:",
  "worker-src 'self' blob:",
  "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'",
  "report-uri /api/csp-report",
].join("; ");

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: { agentUpgrade: "security" },
  // Photos and videos come from the CDN, never from this server.
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "cdn.topsqill.ai" },
      { protocol: "https", hostname: "storage.googleapis.com" },
    ],
  },
  // The API server has no TLS, and an https page can't upload to or load from
  // plain http. Uploads and locally stored photos go through this domain instead
  // (the API's API_PUBLIC_URL points here).
  async rewrites() {
    const api = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
    // Meta's lead webhook and Razorpay's payment webhook also need an https address; they come in here
    // and go straight on to the API untouched (headers and body), so their signatures still check out.
    return api ? [
      { source: "/v1/media/:path*", destination: `${api}/v1/media/:path*` },
      { source: "/v1/ads/meta/webhook", destination: `${api}/v1/ads/meta/webhook` },
      { source: "/v1/payments/razorpay/webhook", destination: `${api}/v1/payments/razorpay/webhook` },
    ] : [];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: CSP_ENFORCED },
        { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), payment=(self \"https://checkout.razorpay.com\" \"https://api.razorpay.com\")" },
      ],
    }];
  },
};
export default config;
