/**
 * The YouTube video a campaign's YouTube ads play: a link the member gave, or one of their uploaded
 * videos put on Topsqill's channel for them. Each Topsqill video is uploaded once and reused.
 */
import type { Q } from "./db";
import { youtubeOAuth, youtubeUpload, youtubeVideoState, YouTubeUploadError } from "./youtube-upload";

const MAX_BYTES = 1024 * 1024 * 1024;   // 1 GB: bigger files are refused rather than read into memory

export type UploadState = { status: "uploading" | "uploaded" | "failed"; mediaId: string; videoId?: string; error?: string; at: string };

async function setState(q: Q, campaignId: string, st: UploadState) {
  await q("update campaigns set creatives = coalesce(creatives, '{}'::jsonb) || jsonb_build_object('youtubeUpload', $2::jsonb) where id = $1", [campaignId, JSON.stringify(st)]);
}

/** The first ready video the member picked for the ads, if any. */
export async function pickedVideo(q: Q, mediaIds: string[]) {
  if (!mediaIds.length) return null;
  const rows = await q<{ id: string; object_path: string; mime_type: string; bytes: number | null; youtube_video_id: string | null }>(
    "select id, object_path, mime_type, bytes, youtube_video_id from media where id = any($1) and kind = 'video' and status = 'ready'", [mediaIds]);
  return mediaIds.map((id) => rows.find((r) => r.id === id)).find(Boolean) ?? null;
}

/**
 * Makes sure the campaign has a YouTube video: uploads the picked video (once) when there's no link.
 * Returns the video id, or throws with a reason a member can act on.
 */
export async function ensureCampaignVideo(q: Q, campaignId: string): Promise<string> {
  const [c] = await q<{ id: string; name: string; city: string | null; youtube_video_id: string | null; media_ids: string[] | null; creatives: Record<string, any> | null }>(
    "select id, name, city, youtube_video_id, media_ids, creatives from campaigns where id = $1", [campaignId]);
  if (!c) throw new Error("Campaign not found.");
  if (c.youtube_video_id) return c.youtube_video_id;
  // The video chosen for YouTube first; else the first video picked for the ads.
  const v = await pickedVideo(q, [c.creatives?.youtubeMediaId, ...(c.media_ids ?? [])].filter(Boolean));
  if (!v) throw new Error("Add the YouTube link of your video, or pick one of your videos for Topsqill to put on YouTube.");
  const done = async (videoId: string) => {
    await q("update campaigns set youtube_video_id = $2 where id = $1 and youtube_video_id is null", [campaignId, videoId]);
    await setState(q, campaignId, { status: "uploaded", mediaId: v.id, videoId, at: new Date().toISOString() });
    return videoId;
  };
  if (v.youtube_video_id) return done(v.youtube_video_id);
  const o = await youtubeOAuth();
  if (!o) throw new Error("Topsqill can't upload to YouTube yet (Admin → Ads): paste the video's YouTube link instead.");
  const prev = c.creatives?.youtubeUpload as UploadState | undefined;
  if (prev?.status === "uploading" && prev.mediaId === v.id && Date.now() - Date.parse(prev.at) < 20 * 60_000) {
    throw new Error("Your video is still uploading to YouTube: approve again in a few minutes.");
  }
  if (v.bytes && v.bytes > MAX_BYTES) throw new Error("That video is over 1 GB: upload a shorter one, or paste its YouTube link.");
  await setState(q, campaignId, { status: "uploading", mediaId: v.id, at: new Date().toISOString() });
  try {
    const { readUpload } = await import("../media/storage");   // loaded on use: it reads storage settings at import
    const body = await readUpload(v.object_path);
    const id = await youtubeUpload(o, {
      body, mimeType: v.mime_type || "video/mp4",
      title: `${c.name.replace(/\s*\(copy\)\s*$/i, "")}${c.city ? ` · ${c.city}` : ""}`,
      description: "Shared on Topsqill.",
    });
    await q("update media set youtube_video_id = $2 where id = $1", [v.id, id]);
    return done(id);
  } catch (e) {
    const error = (e as Error).message.slice(0, 300);
    await setState(q, campaignId, { status: "failed", mediaId: v.id, error, at: new Date().toISOString() });
    throw e instanceof YouTubeUploadError ? e : new Error(`Couldn't put the video on YouTube: ${error}`);
  }
}

/** Before launch: an uploaded video must be processed and not locked private. Links members pasted aren't checked. */
export async function checkUploadedVideo(campaign: { youtube_video_id?: string | null; creatives?: Record<string, any> | null }) {
  const up = campaign.creatives?.youtubeUpload as UploadState | undefined;
  if (!campaign.youtube_video_id || up?.videoId !== campaign.youtube_video_id) return;
  const o = await youtubeOAuth();
  if (!o) return;
  const st = await youtubeVideoState(o, campaign.youtube_video_id);
  if (!st.ready) throw new Error(`YouTube: ${st.problem}.`);
}
