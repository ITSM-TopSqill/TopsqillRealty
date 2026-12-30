import { NextResponse } from "next/server";
import { API_URL } from "@/lib/api";
import { getRefreshToken, setSession } from "@/lib/session";
import type { Tokens } from "@/lib/session-cookies";

/**
 * Turns the signed-in buyer into a seller. The sign-in token carries the account
 * type, so the session is renewed before and after: before, so the change is sure
 * to have a valid token; after, so the seller pages open straight away.
 */
export async function POST() {
  const fail = (message: string, status: number) => NextResponse.json({ message }, { status });
  const renew = async (refreshToken: string) => {
    const res = await fetch(`${API_URL}/v1/auth/refresh`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken }), cache: "no-store",
    });
    if (!res.ok) return null;
    const tokens = (await res.json()) as Tokens;
    await setSession(tokens);
    return tokens;
  };
  const current = await getRefreshToken();
  const before = current ? await renew(current) : null;
  if (!before) return fail("Please sign in again.", 401);

  const res = await fetch(`${API_URL}/v1/me/become-seller`, { method: "POST", headers: { authorization: `Bearer ${before.accessToken}` }, cache: "no-store" });
  if (!res.ok) return fail(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? "That didn't work. Please try again.", res.status);

  if (!(await renew(before.refreshToken))) return fail("You're a seller now. Sign out and in again to see My Business.", 500);
  return NextResponse.json({ ok: true });
}
