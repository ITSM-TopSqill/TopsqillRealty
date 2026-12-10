import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://topsqill.tech";
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/leads", "/my-business", "/messages", "/notifications", "/onboarding", "/admin"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
