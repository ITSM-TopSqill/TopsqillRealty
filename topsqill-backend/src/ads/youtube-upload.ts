/**
 * Puts a member's video on Topsqill's own YouTube channel (unlisted), so YouTube ads can play it
 * without the member ever opening YouTube. Uses the YouTube Data API with the channel owner's sign-in
 * (the youtube-oauth secret).
 *
 * Until Google audits Topsqill's app, YouTube locks API uploads to private, and private videos can't
 * run as ads: youtubeVideoState reports that plainly instead of failing at launch.
 */
import { adsSecret } from "./secrets";

export type YouTubeOAuth = { client_id: string; client_secret: string; refresh_token: string };
export class YouTubeUploadError extends Error {}

export async function youtubeOAuth(): Promise<YouTubeOAuth | null> {
  const raw = await adsSecret("youtube-oauth");
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as YouTubeOAuth;
    return o.client_id && o.client_secret && o.refresh_token ? o : null;
  } catch { return null; }
}

const tokens = new Map<string, { token: string; until: number }>();
async function accessToken(o: YouTubeOAuth) {
  const key = o.refresh_token;   // the whole key: members' own channels are kept apart here too
  const hit = tokens.get(key);
  if (hit && hit.until > Date.now() + 60_000) return hit.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: o.client_id, client_secret: o.client_secret, refresh_token: o.refresh_token }),
  });
  const j = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !j.access_token) throw new YouTubeUploadError(`YouTube sign-in failed: ${j.error_description ?? j.error ?? res.status}`);
  tokens.set(key, { token: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

function apiError(j: any, status: number) {
  const e = j?.error;
  const reason = e?.errors?.[0]?.reason as string | undefined;
  if (status === 403 && /insufficient|scope/i.test(`${reason} ${e?.message}`)) return "the YouTube sign-in doesn't allow uploads: create it with the youtube.upload scope";
  if (reason === "quotaExceeded" || reason === "uploadLimitExceeded") return "YouTube's daily upload limit for Topsqill is used up: it resets tomorrow";
  return e?.message ?? String(status);
}

/** Uploads a video (resumable) and returns its YouTube id. */
export async function youtubeUpload(o: YouTubeOAuth, v: { body: Buffer; mimeType: string; title: string; description?: string; privacy?: "unlisted" | "public" | "private"; madeForKids?: boolean }) {
  const token = await accessToken(o);
  const meta = {
    snippet: { title: v.title.replace(/[<>]/g, "").slice(0, 100) || "Topsqill video", description: (v.description ?? "").replace(/[<>]/g, "").slice(0, 4900), categoryId: "22" },
    status: { privacyStatus: v.privacy ?? "unlisted", selfDeclaredMadeForKids: v.madeForKids ?? false, embeddable: true },
  };
  const start = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-type": v.mimeType, "x-upload-content-length": String(v.body.length) },
    body: JSON.stringify(meta),
  });
  if (!start.ok) throw new YouTubeUploadError(`YouTube upload refused: ${apiError(await start.json().catch(() => ({})), start.status)}`);
  const at = start.headers.get("location");
  if (!at) throw new YouTubeUploadError("YouTube didn't return an upload address.");
  const put = await fetch(at, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": v.mimeType, "content-length": String(v.body.length) }, body: new Uint8Array(v.body) });
  const j = await put.json().catch(() => ({})) as { id?: string };
  if (!put.ok || !j.id) throw new YouTubeUploadError(`YouTube upload failed: ${apiError(j, put.status)}`);
  return j.id;
}

export type VideoState = { ready: boolean; problem?: string; privacy?: string; upload?: string };

/** Whether an uploaded video can play in an ad yet: processed, and not locked private. */
export async function youtubeVideoState(o: YouTubeOAuth, id: string): Promise<VideoState> {
  const token = await accessToken(o);
  const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status,processingDetails&id=${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({})) as { items?: { status?: { uploadStatus?: string; privacyStatus?: string; failureReason?: string; rejectionReason?: string } }[] };
  if (!res.ok) return { ready: false, problem: `couldn't check the video on YouTube (${apiError(j, res.status)})` };
  const st = j.items?.[0]?.status;
  if (!st) return { ready: false, problem: "the video isn't on YouTube any more" };
  return videoStateOf(st);
}

export function videoStateOf(st: { uploadStatus?: string; privacyStatus?: string; failureReason?: string; rejectionReason?: string }): VideoState {
  const base = { privacy: st.privacyStatus, upload: st.uploadStatus };
  if (st.uploadStatus === "failed") return { ...base, ready: false, problem: `YouTube couldn't process the video (${st.failureReason ?? "unknown reason"})` };
  if (st.uploadStatus === "rejected") return { ...base, ready: false, problem: `YouTube rejected the video (${st.rejectionReason ?? "unknown reason"})` };
  if (st.uploadStatus === "deleted") return { ...base, ready: false, problem: "the video was deleted on YouTube" };
  if (st.privacyStatus === "private") return { ...base, ready: false, problem: "YouTube kept the video private, so it can't run as an ad. Until Google audits Topsqill's YouTube app, its uploads are locked to private" };
  if (st.uploadStatus !== "processed") return { ...base, ready: false, problem: "YouTube is still processing the video: approve again in a few minutes" };
  return { ...base, ready: true };
}

/** The channel uploads go to, for Admin's connection check. */
export async function youtubeChannel(o: YouTubeOAuth) {
  const token = await accessToken(o);
  const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({})) as { items?: { id: string; snippet?: { title?: string } }[] };
  if (!res.ok) throw new YouTubeUploadError(apiError(j, res.status));
  const ch = j.items?.[0];
  if (!ch) throw new YouTubeUploadError("this Google sign-in has no YouTube channel");
  return { id: ch.id, title: ch.snippet?.title ?? ch.id };
}
