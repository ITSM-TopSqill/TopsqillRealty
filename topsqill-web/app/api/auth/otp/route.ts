import { NextRequest, NextResponse } from "next/server";
import { API_URL } from "@/lib/api";
import { visitorHeaders } from "@/lib/client-ip";

/** Asks the API to send a sign-in or sign-up code by email or to a mobile number. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const res = await fetch(`${API_URL}/v1/auth/code/request`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...visitorHeaders(req.headers),
    },
    body: JSON.stringify({ channel: body?.channel, identifier: body?.identifier, intent: body?.intent }),
    cache: "no-store",
  }).catch(() => null);
  // While the API restarts (a deploy) it can't answer, or answers with a non-JSON error page.
  const data = res ? await res.json().catch(() => null) : null;
  if (!res || !data) return NextResponse.json({ message: "Topsqill is restarting for an update. Please try again in a minute." }, { status: 503 });
  return NextResponse.json(data, { status: res.status });
}
