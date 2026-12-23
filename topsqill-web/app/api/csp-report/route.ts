import { NextRequest, NextResponse } from "next/server";

/**
 * Receives Content-Security-Policy violation reports from browsers and logs a short summary.
 * Only the directive, the blocked host and the page path are kept: never query strings, cookies or user input.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 16 * 1024;

function pathOnly(url: string | undefined) {
  if (!url) return "";
  try { return new URL(url).pathname.slice(0, 120); } catch { return ""; }
}

function hostOnly(url: string | undefined) {
  if (!url) return "";
  try { return new URL(url).host.slice(0, 120); } catch { return url.slice(0, 40); }
}

export async function POST(req: NextRequest) {
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BYTES) return new NextResponse(null, { status: 413 });
  try {
    const parsed = JSON.parse(text) as unknown;
    const reports = Array.isArray(parsed) ? parsed : [parsed];
    for (const r of reports.slice(0, 20)) {
      const body = ((r as { body?: Record<string, string> })?.body ?? (r as { "csp-report"?: Record<string, string> })["csp-report"] ?? {}) as Record<string, string>;
      console.warn("[csp]", JSON.stringify({
        directive: body["effective-directive"] ?? body["violated-directive"] ?? "",
        blocked: hostOnly(body["blocked-url"] ?? body["blockedURL"]),
        page: pathOnly(body["document-url"] ?? body["documentURL"]),
        reportOnly: body["disposition"] === "report",
      }));
    }
  } catch {
    // Malformed reports are ignored.
  }
  return new NextResponse(null, { status: 204 });
}
