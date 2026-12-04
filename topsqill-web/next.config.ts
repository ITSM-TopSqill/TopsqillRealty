import type { NextConfig } from "next";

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
    return api ? [{ source: "/v1/media/:path*", destination: `${api}/v1/media/:path*` }] : [];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    }];
  },
};
export default config;
