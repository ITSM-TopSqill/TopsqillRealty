import { NextRequest, NextResponse } from "next/server";
import { API_URL } from "@/lib/api";
import { setSession } from "@/lib/session";

/** Checks the code (signing in, or creating the account) and stores the tokens as httpOnly cookies. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const res = await fetch(`${API_URL}/v1/auth/code/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      channel: body?.channel, identifier: body?.identifier, code: body?.code, intent: body?.intent,
      profile: body?.intent === "signup" ? body?.profile : undefined,
      device: req.headers.get("user-agent")?.slice(0, 160),
    }),
    cache: "no-store",
  }).catch(() => null);
  // While the API restarts (a deploy) it can't answer, or answers with a non-JSON error page.
  const data = res ? await res.json().catch(() => null) : null;
  if (!res || !data) return NextResponse.json({ message: "Topsqill is restarting for an update. Please try again in a minute. Your code still works." }, { status: 503 });
  if (!res.ok) return NextResponse.json(data, { status: res.status });

  await setSession(data);
  // The tokens themselves never reach the browser.
  return NextResponse.json({ ok: true, isNew: data.isNew, user: data.user });
}
