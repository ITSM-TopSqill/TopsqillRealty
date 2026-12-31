"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { compact, timeAgo } from "@/lib/format";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { AdPagePicker } from "./AdPagePicker";
import { LinkedInAudience } from "./LinkedInAudience";
import { CreativeStudio } from "./CreativeStudio";
import { MediaSources } from "./MediaSources";
import { useChoice } from "./PlatformChoice";

type Info = {
  status: string; enabled: boolean; platforms: { meta: boolean; google: boolean; youtube?: boolean; linkedin?: boolean }; chosen: string[]; mediaIds: string[];
  /** The YouTube video the YouTube ads would play (chosen before, or the listing's own). */
  youtubeUrl?: string | null;
  /** Topsqill can put the member's own video on its YouTube channel, so a link is optional. */
  youtubeAuto?: boolean;
  /** The video chosen for YouTube before. */
  youtubeMediaId?: string | null;
  youtubeUpload?: { status: "uploading" | "uploaded" | "failed"; videoId?: string; error?: string } | null;
  feePct: number; minBudgetInr: number; wallet: { balancePaise: number; heldPaise: number }; holdPaise: number; chargedPaise: number;
  advanced?: { startDate?: string; objective?: string; whatsappStatus?: boolean } | null;
  reviewNote?: string | null; submittedAt?: string | null; launchedAt?: string | null; endsAt?: string | null; endReason?: string | null;
  autoOptimize: boolean; optimizedAt?: string | null; optimizeNote?: string | null; autopilotCheckedAt?: string | null;
  optimizations?: { kind: string; note: string; ok: boolean; at: string }[];
  results: { spendInr: number; clicks: number; impressions: number; leads: number; qualifiedLeads: number; costPerQualifiedLeadInr: number | null };
  /** What the Facebook/Instagram ads do: the results that matter follow it. */
  objective?: "leads" | "traffic" | "awareness";
  viewerIsAdmin?: boolean;
  deliveries: { platform: string; status: string; error?: string | null; stats?: Record<string, number> & { meta?: { name: string; status: string; issues: string[]; blocked?: { code: string; text: string }[]; account?: { limitPaise: number; usedPaise: number } }[] }; spendPaise: number; budgetInr: number; syncedAt?: string | null }[];
  photos: { id: string; kind: string; thumb: string | null; url?: string | null }[]; hasMapPin: boolean; problems: string[]; errors?: string[];
  versions?: { n: number; headline: string | null; primaryText: string | null; on: boolean }[];
};
const PLATFORM = { meta: { name: "Facebook and Instagram", icon: "📘", note: "Lead form ads: people send their name and number without leaving the app." },
  google: { name: "Google Search", icon: "🔎", note: "Shows when people search for homes in this locality." },
  youtube: { name: "YouTube", icon: "▶️", note: "Your video on YouTube, Shorts and the YouTube feed, to people in the city." },
  linkedin: { name: "LinkedIn", icon: "💼", note: "Professionals in the city, by job, seniority and company size. Clicks cost more (often ₹100–300): best for offices, B2B, commercial and premium projects." } } as const;
type PlatformKey = keyof typeof PLATFORM;
/** How the budget is split (the same weights the server uses): Meta most, Search and YouTube equal smaller slices. */
const WEIGHT: Record<PlatformKey, number> = { meta: 7, google: 3, youtube: 3, linkedin: 3 };
/** What "Let AI optimise" does for the platforms this campaign runs on. */
function optimiseText(chosen: string[], liveCount: number) {
  const parts: string[] = [];
  if (chosen.includes("meta")) parts.push("on Facebook/Instagram, when Meta spends less than half the budget for 2 days it reaches more people one safe step at a time (never while Meta is still learning)");
  if (chosen.includes("linkedin")) parts.push("on LinkedIn, when it spends less than half the budget for 2 days it first widens the audience, then raises the most paid per click about 20% (never above Admin's ceiling, 2 days between changes)");
  parts.push("it pauses a text version that does clearly worse than another");
  if (liveCount > 1) parts.push("it moves budget between the platforms toward cheaper qualified leads");
  return `${parts.join("; ")}. Never past the budget you approved, and every change is shown here with its reason.`;
}

const shareOf = (chosen: string[], p: PlatformKey) => {
  const sum = chosen.reduce((a, x) => a + (WEIGHT[x as PlatformKey] ?? 0), 0);
  return sum && chosen.includes(p) ? WEIGHT[p] / sum : 0;
};
/** The video id in a YouTube link (watch, youtu.be, Shorts), or null. */
const youtubeId = (u: string) => /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(u.trim())?.[1] ?? null;
/** Google's floor for a YouTube (Demand Gen) daily budget is about US$5; Topsqill asks for ₹500. */
const YT_MIN_DAILY_INR = 500;
/** LinkedIn's own daily minimum is about US$10; Topsqill asks for ₹1,000. */
const LI_MIN_DAILY_INR = 1000;
/** Meta's own state for an ad set or ad, in plain words. */
const META_STATUS: Record<string, string> = {
  ACTIVE: "running", PENDING_REVIEW: "in Meta's review", IN_PROCESS: "being processed", PAUSED: "paused", CAMPAIGN_PAUSED: "paused",
  ADSET_PAUSED: "paused", DISAPPROVED: "rejected by Meta", WITH_ISSUES: "has a problem", PENDING_BILLING_INFO: "waiting for a payment method on the ad account",
  PREAPPROVED: "approved, starting soon", ARCHIVED: "archived", DELETED: "deleted",
};
const META_BAD = new Set(["DISAPPROVED", "WITH_ISSUES", "PENDING_BILLING_INFO"]);
const rs = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/**
 * Running the campaign's ads on Topsqill's Meta and Google accounts: choose
 * where and how much, see what's set aside from the wallet, send for review;
 * then live results with pause, resume and end.
 */
export function RunAds({ campaignId, budgetInr, days, listingId, listingMediaIds = [], businessId }: { campaignId: string; budgetInr: number; days: number; listingId?: string | null; listingMediaIds?: string[]; businessId?: string }) {
  const router = useRouter();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [ytUrl, setYtUrl] = useState("");
  // The member's own video for YouTube ("" = none: a link is used instead).
  const [ytVideo, setYtVideo] = useState<string | null>(null);
  const [ytUploads, setYtUploads] = useState<UploadedItem[]>([]);
  const [ytAdd, setYtAdd] = useState<"upload" | "create" | null>(null);
  const [budget, setBudget] = useState(budgetInr);
  const [nDays, setDays] = useState(days);
  const [picked, setPicked] = useState<string[]>([]);
  const [agree, setAgree] = useState(false);
  const [uploads, setUploads] = useState<UploadedItem[]>([]);
  const [showUploader, setShowUploader] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addInr, setAddInr] = useState(0);
  const [addDays, setAddDays] = useState(0);
  const [attaching, setAttaching] = useState(false);
  const listingMediaRef = useRef(listingMediaIds);
  // Tell the rest of the page which platforms these ads are for (once sent, the ones they were sent with).
  const shared = useChoice();
  useEffect(() => {
    if (!info) return;
    const draft = info.status === "draft" || info.status === "rejected";
    const video = info.photos.find((p) => p.id === ytVideo && p.kind === "video")?.url ?? null;
    shared?.set({ platforms: draft ? platforms : info.chosen, youtubeVideo: video, youtubeLink: ytUrl });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, platforms, ytVideo, ytUrl]);
  const attached = useRef(new Set<string>());

  function apply(i: Info) {
    setInfo(i);
    setPlatforms((p) => (p.length ? p : i.chosen.length ? i.chosen : (["meta", "google"] as const).filter((k) => i.platforms[k])));
    setYtUrl((u) => u || i.youtubeUrl || "");
    const videos = i.photos.filter((x) => x.kind === "video");
    setYtVideo((v) => v ?? i.youtubeMediaId ?? (i.youtubeAuto && !i.youtubeUrl && videos.length === 1 ? videos[0].id : null));
    setPicked((p) => (p.length ? p : i.mediaIds.length ? i.mediaIds : i.photos.filter((x) => x.kind === "image").slice(0, 4).map((x) => x.id)));
  }
  useEffect(() => { clientApi<Info>(`/v1/campaigns/${campaignId}/ads`).then(apply).catch((e) => setError((e as Error).message)); }, [campaignId]);

  // Each photo that finishes uploading is attached to the listing (the list
  // replaces the old one, so the existing photos and plans go back in too) -
  // or, for a listing-less campaign, straight onto the campaign itself -
  // then picked for these ads automatically.
  useEffect(() => {
    const ready = [...uploads, ...ytUploads].filter((u) => u.status === "ready" && !attached.current.has(u.mediaId));
    const forYouTube = new Set(ytUploads.map((u) => u.mediaId));
    if (!ready.length) return;
    setAttaching(true);
    (async () => {
      for (const u of ready) attached.current.add(u.mediaId);
      try {
        if (listingId) {
          const next = [...listingMediaRef.current, ...ready.map((u) => u.mediaId)];
          await clientApi(`/v1/listings/${listingId}`, { method: "PATCH", body: { mediaIds: next } });
          listingMediaRef.current = next;
        } else {
          await clientApi(`/v1/campaigns/${campaignId}/media`, { method: "PATCH", body: { mediaIds: ready.map((u) => u.mediaId) } });
        }
        const i = await clientApi<Info>(`/v1/campaigns/${campaignId}/ads`);
        apply(i);
        // A video added for YouTube is chosen there, and leaves the other platforms' pictures alone.
        const mine = ready.find((u) => forYouTube.has(u.mediaId));
        if (mine) { setYtVideo(mine.mediaId); setYtUrl(""); setYtAdd(null); setYtUploads([]); }
        setPicked((p) => [...new Set([...p, ...ready.filter((u) => !forYouTube.has(u.mediaId)).map((u) => u.mediaId)])].slice(0, 6));
      } catch (e) { setError((e as Error).message); }
      finally { setAttaching(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploads, ytUploads]);

  // Saved as soon as it's ticked, on top of the latest saved settings.
  async function setWhatsappStatus(on: boolean) {
    setError(""); setBusy("whatsapp");
    try {
      const c = await clientApi<{ advanced: Record<string, unknown> | null }>(`/v1/campaigns/${campaignId}`);
      await clientApi(`/v1/campaigns/${campaignId}/advanced`, { method: "PATCH", body: { advanced: { ...(c.advanced ?? {}), whatsappStatus: on || undefined } } });
      setInfo((i) => (i ? { ...i, advanced: { ...(i.advanced ?? {}), whatsappStatus: on } } : i));
      router.refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }

  // Takes a video off this campaign (it stays in "Your uploads"). A listing's own video is only unticked.
  async function removeVideo(mediaId: string) {
    setError("");
    try {
      if (!listingId) await clientApi(`/v1/campaigns/${campaignId}/media/${mediaId}`, { method: "DELETE" });
      setYtVideo(""); setYtUrl("");
      setPicked((p) => p.filter((x) => x !== mediaId));
      setUploads((u) => u.filter((x) => x.mediaId !== mediaId));
      if (!listingId) {
        const i = await clientApi<Info>(`/v1/campaigns/${campaignId}/ads`);
        setInfo(i); setYtUrl(i.youtubeUrl ?? "");
        router.refresh();
      }
    } catch (e) { setError((e as Error).message); }
  }

  async function act(path: string, body?: unknown, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(path); setError("");
    try {
      const i = await clientApi<Info>(`/v1/campaigns/${campaignId}/${path}`, { method: "POST", body });
      apply(i);
      if (i.errors?.length) setError(i.errors.join(" · "));
      router.refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }

  const [warm, setWarm] = useState<string | null>(null);
  async function buildWarm() {
    setBusy("warm"); setError("");
    try {
      const r = await clientApi<{ name: string }>(`/v1/audiences/form-dropoffs/${campaignId}`, { method: "POST" });
      setWarm(`Made "${r.name}". Pick it under "Your own audiences" in your next campaign.`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }

  if (!info) return <section className="card pad" style={{ marginBottom: 16 }}>{error ? <p className="error small">{error}</p> : <p className="muted small">Loading…</p>}</section>;

  const s = info.status;
  const holdPaise = Math.round(budget * 100 * (1 + info.feePct / 100));
  const short = Math.max(holdPaise - info.wallet.balancePaise, 0);
  const videos = info.photos.filter((x) => x.kind === "video");
  const onYouTube = platforms.includes("youtube");
  const youTubeOnly = onYouTube && platforms.length === 1;
  const ownVideo = onYouTube && info.youtubeAuto && videos.some((v) => v.id === ytVideo) ? ytVideo : null;
  // What the ads will show: YouTube alone needs only its video.
  const sending = youTubeOnly && ownVideo ? [ownVideo] : picked;
  // Every reason "Send for review" is greyed out, said next to the button.
  const blockers = [
    ...info.problems,
    ...(!platforms.length ? ["Choose where to run the ads."] : []),
    ...(onYouTube && !ownVideo && !youtubeId(ytUrl)
      ? [info.youtubeAuto ? "Choose a video for YouTube, or paste a YouTube link (or untick YouTube)." : "Paste the YouTube link of your video (or untick YouTube)."] : []),
    ...(platforms.includes("youtube") && Math.floor((budget * shareOf(platforms, "youtube")) / Math.max(nDays, 1)) < YT_MIN_DAILY_INR
      ? [`YouTube needs at least ₹${YT_MIN_DAILY_INR} a day of its own: raise the budget, run fewer days, or untick YouTube.`] : []),
    ...(platforms.includes("linkedin") && Math.floor((budget * shareOf(platforms, "linkedin")) / Math.max(nDays, 1)) < LI_MIN_DAILY_INR
      ? [`LinkedIn needs at least ₹${LI_MIN_DAILY_INR.toLocaleString("en-IN")} a day of its own: raise the budget, run fewer days, or untick LinkedIn.`] : []),
    ...(platforms.includes("linkedin") && !info.photos.some((p) => p.kind === "image" && picked.includes(p.id)) ? ["LinkedIn ads need a photo: pick at least one."] : []),
    ...(!sending.length ? ["Pick at least one photo or a video."] : []),
    ...(short > 0 ? [`Add ${rs(short)} to your wallet.`] : []),
    ...(!agree ? ["Tick the confirmation box."] : []),
  ];
  const anyPlatform = info.platforms.meta || info.platforms.google || !!info.platforms.youtube || !!info.platforms.linkedin;

  /* ---------------- running, paused, finished ---------------- */
  if (["active", "paused", "completed"].includes(s)) {
    const left = info.endsAt ? Math.max(Math.ceil((new Date(info.endsAt).getTime() - Date.now()) / 86_400_000), 0) : null;
    const cpl = info.results.leads ? Math.round(info.chargedPaise / info.results.leads) : null;
    // What Meta says is stopping the ads, so "live" is never shown over ads nobody can see.
    const states = info.deliveries.filter((d) => d.status === "live").flatMap((d) => d.stats?.meta ?? []);
    const metaAds = states.filter((m) => m.name.startsWith("Ad:"));
    const checks = s === "active" ? [...new Map(states.flatMap((m) => m.blocked ?? []).map((c) => [c.code + c.text, c])).values()] : [];
    const account = states.find((m) => m.account)?.account;
    const rejectedAds = s === "active" && metaAds.length > 0 && metaAds.every((m) => m.status === "DISAPPROVED") ? metaAds : [];
    const words = [...new Set(rejectedAds.flatMap((m) => m.issues.map((x) => x.trim())))];
    // Meta's catch-all wording names no policy and no part of the ad, so say that plainly.
    const vague = !words.length || words.every((x) => x.includes("content that is not allowed"));
    const stopped: { title: string; detail: string; fix: string; quote?: string }[] = [
      ...checks.map((c) => c.code === "spending_limit_reached" ? {
        title: "The Meta ad account has reached its spending limit",
        detail: `${account ? `Limit ${rs(account.limitPaise)}, used ${rs(account.usedPaise)}. ` : ""}This limit is for Topsqill's whole ad account, not your campaign budget: ${rs(Math.max(info.holdPaise - info.chargedPaise, 0))} of your campaign is still unspent.`,
        fix: info.viewerIsAdmin ? "In Meta Ads Manager, open Billing & payments → Account spending limit, then raise or reset it." : "Topsqill has to raise the limit. You don't need to add money.",
      } : { title: "Meta can't deliver the ad", detail: c.text, fix: info.viewerIsAdmin ? "Open the ad in Meta Ads Manager to resolve this." : "Contact Topsqill to resolve this." }),
      ...(rejectedAds.length ? [{
        title: "Meta rejected the ad",
        detail: vague ? "Meta did not say which policy, or whether the problem is the text, the picture or the form." : "Meta's reason is below.",
        fix: info.viewerIsAdmin ? "In Meta, open Business Support Home, select this ad and request a review. It may show the policy there." : "Contact Topsqill to ask Meta for a review.",
        quote: words.join(" "),
      }] : []),
    ];
    // Another platform may still be showing ads even when Facebook and Instagram aren't.
    const allStopped = stopped.length > 0 && info.deliveries.filter((d) => d.status === "live").every((d) => d.platform === "meta");
    return (
      <section className="card pad" style={{ marginBottom: 16, borderLeft: `4px solid ${allStopped ? "#c0392b" : s === "active" ? "#12B76A" : s === "paused" ? "#E08A00" : "#6A3FE0"}` }}>
        <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 style={{ fontSize: 18 }}>{allStopped ? "🔴 Your ads are not showing" : s === "active" ? "🟢 Your ads are live" : s === "paused" ? "⏸ Ads paused" : `✓ Campaign finished${info.endReason ? `: ${info.endReason.toLowerCase()}` : ""}`}</h2>
            <p className="small muted" style={{ margin: "2px 0 0" }}>
              {info.launchedAt ? `Started ${timeAgo(info.launchedAt)}` : ""}{left != null && s !== "completed" ? ` · ${left} day${left === 1 ? "" : "s"} left` : ""}
              {s !== "completed" ? ` · ${rs(Math.max(info.holdPaise - info.chargedPaise, 0))} of ${rs(info.holdPaise)} left` : ""}
            </p>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <button className="btn btn-g sm" disabled={!!busy} onClick={() => act("refresh")}>{busy === "refresh" ? "Updating…" : "↻ Update results"}</button>
            {s === "active" ? <button className="btn btn-o sm" disabled={!!busy} onClick={() => act("pause")}>{busy === "pause" ? "Pausing…" : "Pause"}</button> : null}
            {s === "paused" ? <button className="btn btn-ai sm" disabled={!!busy} onClick={() => act("resume")}>{busy === "resume" ? "Resuming…" : "Resume"}</button> : null}
            {s !== "completed" ? <button className="btn btn-g sm" disabled={!!busy} onClick={() => act("end", undefined, "End this campaign now? The ads stop, and the unspent money goes back to your wallet.")}>End</button> : null}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 10, marginTop: 12 }}>
          {(info.objective === "traffic"
            // Visits: clicks to the page are the result; enquiries from the page still count.
            ? [["Clicks", compact(info.results.clicks)], ["Cost per click", info.results.clicks && info.chargedPaise ? rs(Math.round(info.chargedPaise / info.results.clicks)) : "—"],
                ["Spent", rs(info.chargedPaise)], ["Seen", compact(info.results.impressions)], ["Enquiries", String(info.results.leads)]]
            : info.objective === "awareness"
            // Reach: how many times it was seen, and what 1,000 views cost.
            ? [["Seen", compact(info.results.impressions)], ["Cost per 1,000 seen", info.results.impressions && info.chargedPaise ? rs(Math.round((info.chargedPaise * 1000) / info.results.impressions)) : "—"],
                ["Spent", rs(info.chargedPaise)], ["Clicks", compact(info.results.clicks)], ["Enquiries", String(info.results.leads)]]
            : [["Leads", String(info.results.leads)], ["Qualified", String(info.results.qualifiedLeads)], ["Spent", rs(info.chargedPaise)], ["Cost per lead", cpl ? rs(cpl) : "—"],
                ["Cost per qualified lead", info.results.costPerQualifiedLeadInr ? `₹${info.results.costPerQualifiedLeadInr.toLocaleString("en-IN")}` : "—"],
                ["Clicks", compact(info.results.clicks)], ["Seen", compact(info.results.impressions)]]).map(([k, v], i) => (
            <div key={k} style={{ background: i === 0 ? "var(--brand)" : "var(--soft)", color: i === 0 ? "#fff" : undefined, borderRadius: 12, padding: "10px 12px" }}>
              <div className="small" style={{ fontWeight: 700, opacity: .85 }}>{k}</div>
              <div style={{ font: '800 22px/1.1 "Bricolage Grotesque",system-ui,sans-serif', marginTop: 4 }}>{v}</div>
            </div>
          ))}
        </div>
        {stopped.length ? (
          <div role="alert" className="small" style={{ marginTop: 12, padding: "10px 14px", borderRadius: 12, border: "1px solid #c0392b", color: "#c0392b" }}>
            <b>{stopped.length > 1 ? `${stopped.length} things are stopping your Facebook and Instagram ads:` : "Why your Facebook and Instagram ads are not showing:"}</b>
            <ol style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 8 }}>
              {stopped.map((x) => (
                <li key={x.title + x.detail}>
                  <b>{x.title}</b>
                  <div style={{ color: "var(--ink)" }}>{x.detail}</div>
                  <div style={{ color: "var(--ink)" }}><b>What to do:</b> {x.fix}</div>
                  {x.quote ? <details><summary className="muted">Meta&apos;s exact words</summary><div className="muted">{x.quote}</div></details> : null}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        <div className="col" style={{ gap: 6, marginTop: 12 }}>
          {info.deliveries.map((d) => (
            <div key={d.platform + d.status} className="row small" style={{ gap: 8, flexWrap: "wrap" }}>
              <b>{PLATFORM[d.platform as keyof typeof PLATFORM]?.icon} {PLATFORM[d.platform as keyof typeof PLATFORM]?.name ?? d.platform}</b>
              <span className="pill" style={{ fontSize: 11 }}>{d.status === "live" ? "Running" : d.status === "paused" ? "Paused" : d.status === "failed" ? "Couldn't start" : d.status}</span>
              <span className="muted">{rs(d.spendPaise)} spent · {d.stats?.clicks ?? 0} click{(d.stats?.clicks ?? 0) === 1 ? "" : "s"} · {d.stats?.leads ?? 0} lead{(d.stats?.leads ?? 0) === 1 ? "" : "s"}{d.syncedAt ? ` · updated ${timeAgo(d.syncedAt)}` : ""}</span>
              {d.error ? <span className="error">{d.error}</span> : null}
              {d.stats?.meta?.length ? (
                <div className="small" style={{ flexBasis: "100%", display: "grid", gap: 2, marginTop: 2 }}>
                  {d.stats.meta.map((m, i) => (
                    <span key={i}>
                      <span className="muted">On Meta, {m.name.split(":")[0].toLowerCase()}:</span>{" "}
                      <b style={{ color: META_BAD.has(m.status) ? "var(--red, #c0392b)" : undefined }}>{m.status === "ACTIVE" && stopped.length ? "switched on, but not showing" : META_STATUS[m.status] ?? m.status.toLowerCase().replace(/_/g, " ")}</b>
                      {m.issues.length && !(rejectedAds.length && m.status === "DISAPPROVED") ? <span className="error"> · {m.issues.join(" · ")}</span> : null}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
        {s !== "completed" ? (
          <div style={{ marginTop: 12 }}>
            {!adding ? (
              <button className="btn btn-o sm" disabled={!!busy} onClick={() => setAdding(true)}>+ Add money or days</button>
            ) : (
              <div style={{ padding: "10px 12px", background: "var(--soft)", borderRadius: 12, display: "grid", gap: 8 }}>
                <b className="small">Keep it going</b>
                <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
                  <label className="small" style={{ display: "grid", gap: 4 }}>Add money (₹)
                    <input type="number" min={0} step={500} value={addInr || ""} placeholder="0" onChange={(e) => setAddInr(Math.max(Number(e.target.value) || 0, 0))} style={{ width: 140 }} />
                  </label>
                  <label className="small" style={{ display: "grid", gap: 4 }}>Add days
                    <input type="number" min={0} max={90} value={addDays || ""} placeholder="0" onChange={(e) => setAddDays(Math.min(Math.max(Math.round(Number(e.target.value) || 0), 0), 90))} style={{ width: 100 }} />
                  </label>
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {addInr ? <>{rs(Math.round(addInr * 100 * (1 + info.feePct / 100)))} will be set aside{info.feePct ? ` (incl. ${info.feePct}% fee)` : ""} · your wallet has {rs(info.wallet.balancePaise)}. </> : null}
                  {addDays ? <>The ads run {addDays} more day{addDays === 1 ? "" : "s"}. </> : null}
                  The daily budget is reset so what&apos;s left lasts until the end date. Anything unspent comes back when it ends.
                </p>
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn btn-ai sm" disabled={!!busy || (!addInr && !addDays)}
                    onClick={async () => { await act("add-budget", { addInr, addDays }); setAdding(false); setAddInr(0); setAddDays(0); }}>{busy === "add-budget" ? "Updating the ads…" : "Apply"}</button>
                  <button className="btn btn-g sm" disabled={!!busy} onClick={() => { setAdding(false); setAddInr(0); setAddDays(0); }}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        ) : null}
        {info.versions?.length ? (
          <div style={{ marginTop: 12 }}>
            <b className="small">Text versions on Facebook and Instagram</b>
            <p className="small muted" style={{ margin: "2px 0 6px" }}>Pause one that isn&apos;t working; the others keep running. &ldquo;Who the ads reached&rdquo; below shows each version&apos;s results.</p>
            <div className="col" style={{ gap: 6 }}>
              {info.versions.map((v) => (
                <div key={v.n} className="row small" style={{ gap: 8, alignItems: "center", flexWrap: "wrap", borderTop: "1px solid var(--line)", paddingTop: 6 }}>
                  <span className="pill" style={{ fontSize: 11 }}>Version {v.n}</span>
                  <span style={{ flex: 1, minWidth: 180 }}><b>{v.headline ?? "—"}</b>{v.primaryText ? <span className="muted"> · {v.primaryText.slice(0, 90)}{v.primaryText.length > 90 ? "…" : ""}</span> : null}</span>
                  <span className="muted">{v.on ? "Running" : "Paused"}</span>
                  {s !== "completed" ? (
                    <button className="btn btn-g sm" disabled={!!busy || (v.on && info.versions!.filter((x) => x.on).length < 2)}
                      title={v.on && info.versions!.filter((x) => x.on).length < 2 ? "At least one version keeps running" : undefined}
                      onClick={() => act(`versions/${v.n}`, { on: !v.on })}>{busy === `versions/${v.n}` ? "…" : v.on ? "Pause" : "Restart"}</button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {s !== "completed" && info.deliveries.some((d) => d.status === "live") ? (
          <div className="row" style={{ gap: 8, alignItems: "flex-start", marginTop: 12, padding: "10px 12px", background: "var(--soft)", borderRadius: 12 }}>
            <input id="auto-optimize" type="checkbox" checked={info.autoOptimize} disabled={!!busy}
              onChange={(e) => act("auto-optimize", { on: e.target.checked })} style={{ marginTop: 3 }} />
            <label htmlFor="auto-optimize" className="small">
              <b>Let AI optimise this campaign</b>: {optimiseText(info.chosen, info.deliveries.filter((d) => d.status === "live").length)}
              {info.autopilotCheckedAt ? <div className="muted" style={{ marginTop: 4 }}>✓ Checked on Meta {timeAgo(info.autopilotCheckedAt)}{info.autoOptimize ? "" : " (budget and end date only, while this is off)"}</div> : null}
              {info.autoOptimize && info.optimizeNote ? <div className="muted" style={{ marginTop: 4 }}>Last move{info.optimizedAt ? ` (${timeAgo(info.optimizedAt)})` : ""}: {info.optimizeNote}</div> : null}
            </label>
          </div>
        ) : null}
        {info.optimizations?.some((o) => o.kind.startsWith("advice_")) ? (
          <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 12, background: "rgba(124,92,255,.07)" }}>
            <b className="small">💡 Suggestions from your results</b>
            <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 4 }}>
              {info.optimizations.filter((o) => o.kind.startsWith("advice_")).map((o, i) => <li key={i}>{o.note}</li>)}
            </ul>
          </div>
        ) : null}
        {info.optimizations?.some((o) => !o.kind.startsWith("advice_")) ? (
          <details style={{ marginTop: 10 }} open={info.optimizations.some((o) => !o.ok)}>
            <summary className="small" style={{ cursor: "pointer", fontWeight: 700 }}>What Topsqill changed on these ads ({info.optimizations.filter((o) => !o.kind.startsWith("advice_")).length})</summary>
            <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 4 }}>
              {info.optimizations.filter((o) => !o.kind.startsWith("advice_")).map((o, i) => (
                <li key={i}><span className="muted">{timeAgo(o.at)}:</span> {o.ok ? "" : "⚠️ "}{o.note}</li>
              ))}
            </ul>
          </details>
        ) : null}
        {info.deliveries.some((d) => d.platform === "meta") && ["active", "paused", "completed"].includes(s) ? (
          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
            <button type="button" className="btn btn-o sm" disabled={!!busy} onClick={buildWarm}>{busy === "warm" ? "Making…" : "🎯 Re-target people who opened the form"}</button>
            <span className="muted small">{warm ?? "An audience of everyone who opened this ad's form but didn't send it, for your next campaign."}</span>
          </div>
        ) : null}
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          Leads from these ads arrive on the business&apos;s Leads tab in <Link href="/my-business">My Business</Link> straight away. Spend is charged from your wallet as it happens{info.feePct ? `, plus a ${info.feePct}% service fee` : ""}; results update every 15 minutes.
        </p>
        {error ? <p className="error small" role="alert">{error}</p> : null}
      </section>
    );
  }

  /* ---------------- approved, waiting for its start date ---------------- */
  if (s === "scheduled") {
    return (
      <section className="card pad" style={{ marginBottom: 16, borderLeft: "4px solid #2F7FE6" }}>
        <h2 style={{ fontSize: 18 }}>📅 Approved · starts {info.advanced?.startDate ? new Date(`${info.advanced.startDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long" }) : "soon"}</h2>
        <p className="small" style={{ margin: "4px 0 8px" }}>
          The ads are created automatically on the start day. {rs(info.holdPaise)} stays set aside from your wallet until then.
        </p>
        <button className="btn btn-g sm" disabled={!!busy} onClick={() => act("withdraw", undefined, "Cancel this campaign before it starts? The money set aside returns to your wallet.")}>{busy ? "…" : "Cancel before it starts"}</button>
        {error ? <p className="error small" role="alert">{error}</p> : null}
      </section>
    );
  }

  /* ---------------- waiting for review ---------------- */
  if (s === "review") {
    return (
      <section className="card pad" style={{ marginBottom: 16, borderLeft: "4px solid #2F7FE6" }}>
        <h2 style={{ fontSize: 18 }}>🕒 In review</h2>
        <p className="small" style={{ margin: "4px 0 8px" }}>
          Our team checks every campaign before it goes live, usually within a few hours. {rs(info.holdPaise)} is set aside from your wallet for it.
          You'll get a notification and an email when the ads start.
        </p>
        <p className="small muted" style={{ margin: 0 }}>Running on: {info.chosen.map((p) => PLATFORM[p as keyof typeof PLATFORM]?.name ?? p).join(", ")}{info.submittedAt ? ` · sent ${timeAgo(info.submittedAt)}` : ""}</p>
        <button className="btn btn-g sm" style={{ marginTop: 10 }} disabled={!!busy} onClick={() => act("withdraw", undefined, "Take this campaign back? The money set aside returns to your wallet.")}>{busy ? "…" : "Take back"}</button>
        {error ? <p className="error small" role="alert">{error}</p> : null}
      </section>
    );
  }

  /* ---------------- set up and send (draft or not approved) ---------------- */
  return (
    <section className="card pad" style={{ marginBottom: 16, border: "2px solid var(--vio)" }}>
      <h2 style={{ fontSize: 18 }}>🚀 Run these ads</h2>
      <p className="small muted" style={{ margin: "2px 0 10px" }}>We run them for you. You only pay from your wallet: no ad accounts or cards needed.</p>

      {info.youtubeUpload && s !== "draft" ? (
        <p className={`small ${info.youtubeUpload.status === "failed" ? "error" : "muted"}`} style={{ margin: "0 0 8px" }}>
          ▶️ YouTube video:{" "}
          {info.youtubeUpload.status === "uploading" ? "uploading to YouTube…"
            : info.youtubeUpload.status === "uploaded" && info.youtubeUpload.videoId
              ? <>on YouTube (<a href={`https://youtu.be/${info.youtubeUpload.videoId}`} target="_blank" rel="noreferrer">watch</a>)</>
              : `couldn't upload: ${info.youtubeUpload.error ?? "unknown error"}`}
        </p>
      ) : null}
      {s === "rejected" && info.reviewNote ? (
        <div className="small" role="status" style={{ background: "color-mix(in srgb,#E5484D 8%,var(--card))", borderLeft: "4px solid #E5484D", padding: "8px 10px", borderRadius: 8, marginBottom: 10 }}>
          <b>Not approved:</b> {info.reviewNote} <span className="muted">Fix this and send it again.</span>
        </div>
      ) : null}
      {!info.enabled || !anyPlatform ? (
        <p className="small" style={{ background: "var(--soft)", padding: "8px 10px", borderRadius: 8 }}>Running ads isn't switched on yet. You can still use the ad text, reel and podcast below.</p>
      ) : null}
      {info.problems.filter((p) => !p.startsWith("Ads aren't")).map((p) => <p key={p} className="small error" style={{ margin: "0 0 6px" }}>⚠ {p}</p>)}

      <fieldset style={{ border: 0, padding: 0, margin: "0 0 12px" }}>
        <legend className="small" style={{ fontWeight: 800, marginBottom: 6 }}>1. Where</legend>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 8 }}>
          {(["meta", "google", "youtube", "linkedin"] as const).map((k) => (
            <div key={k} className="card" style={{ padding: "10px 12px", opacity: info.platforms[k] ? 1 : .5, borderColor: platforms.includes(k) ? "var(--vio)" : undefined }}>
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: 0, cursor: info.platforms[k] ? "pointer" : "not-allowed" }}>
                <input type="checkbox" disabled={!info.platforms[k]} checked={platforms.includes(k)} onChange={(e) => setPlatforms((p) => (e.target.checked ? [...p, k] : p.filter((x) => x !== k)))} style={{ marginTop: 3 }} />
                <span><b>{PLATFORM[k].icon} {PLATFORM[k].name}</b><br /><span className="small muted">{!info.platforms[k] ? "Not available yet" : k === "meta" && info.advanced?.whatsappStatus ? "Ads open the ad's page and its form." : PLATFORM[k].note}</span></span>
              </label>
              {k === "meta" && info.platforms.meta && platforms.includes("meta") ? (
                <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "8px 0 0", paddingTop: 8, borderTop: "1px solid var(--line)", cursor: "pointer" }}>
                  <input type="checkbox" disabled={!!busy} checked={!!info.advanced?.whatsappStatus} onChange={(e) => setWhatsappStatus(e.target.checked)} style={{ marginTop: 3, flex: "none", width: "auto" }} />
                  <span className="small"><b>Also show on WhatsApp Status</b><br /><span className="muted">Enquiries then come through the ad's page, not the form inside the app, so you may get fewer for the same money.</span></span>
                </label>
              ) : null}
              {k === "meta" && info.platforms.meta && platforms.includes("meta") ? <AdPagePicker campaignId={campaignId} fallback="Topsqill" onChange={() => router.refresh()} /> : null}
            </div>
          ))}
        </div>
        {onYouTube ? (
          <div style={{ marginTop: 8, background: "var(--soft)", borderRadius: 12, padding: "10px 12px" }}>
            <b className="small">▶️ Video for YouTube</b>
            {info.youtubeAuto ? (
              <>
                <p className="small muted" style={{ margin: "2px 0 8px" }}>Choose one video. Topsqill puts it on YouTube for you, shown only in the ads. Upright videos also show in Shorts.</p>
                {videos.length ? (
                  <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-start" }} role="radiogroup" aria-label="Video for YouTube">
                    {videos.map((v, i) => (
                      <div key={v.id} style={{ width: 150, borderRadius: 10, padding: 6, background: "var(--card)", border: ytVideo === v.id ? "3px solid var(--vio)" : "1px solid var(--line)" }}>
                        {v.url ? <video src={v.url} controls playsInline preload="metadata" style={{ width: "100%", height: 150, borderRadius: 6, background: "#000" }} /> : <div style={{ height: 150, display: "grid", placeItems: "center" }}>🎬</div>}
                        <label className="row small" style={{ gap: 6, marginTop: 4, cursor: "pointer" }}>
                          <input type="radio" name="yt-video" checked={ytVideo === v.id} onChange={() => { setYtVideo(v.id); setYtUrl(""); }} />
                          Use video {i + 1}
                        </label>
                        {!listingId || ytVideo === v.id ? (
                          <button type="button" className="btn btn-g sm" style={{ width: "100%", marginTop: 4 }} onClick={() => void removeVideo(v.id)}>
                            {listingId ? "Don't use" : "✕ Remove"}
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : <p className="small muted" style={{ margin: 0 }}>No video yet. Add one below.</p>}
                <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-o sm" aria-expanded={ytAdd === "upload"} onClick={() => setYtAdd((x) => (x === "upload" ? null : "upload"))}>⬆ Upload my video</button>
                  <button type="button" className="btn btn-o sm" aria-expanded={ytAdd === "create"} onClick={() => setYtAdd((x) => (x === "create" ? null : "create"))}>🎬 Create from pictures</button>
                </div>
                {ytAdd === "upload" ? (
                  <div style={{ marginTop: 8 }}>
                    <MediaSources social={false} room={1} have={videos.map((v) => v.id)} uploads={["video"]} onAdd={(added) => setYtUploads(added.slice(0, 1))} />
                    <MediaUploader items={ytUploads} onChange={setYtUploads} max={1} accept="video/*" category="video" title="Upload your video" hint="Drag it here, or tap to choose" />
                  </div>
                ) : null}
                {ytAdd === "create" ? (
                  <div style={{ marginTop: 8 }}>
                    <CreativeStudio businessId={businessId} headline="" text="" videoOnly onAdd={() => {}} onClose={() => setYtAdd(null)}
                      onVideo={(item) => { setYtUploads([item]); }} />
                  </div>
                ) : null}
              </>
            ) : null}
            <div className="field" style={{ marginTop: 8 }}>
              <label htmlFor="yt-url" className="small">{info.youtubeAuto ? "Or paste a link, if it's already on YouTube" : <b>Your video&apos;s YouTube link</b>}</label>
              <input id="yt-url" type="url" inputMode="url" placeholder="https://youtu.be/…" value={ownVideo ? "" : ytUrl} onChange={(e) => { setYtUrl(e.target.value); setYtVideo(""); }} />
              {!info.youtubeAuto ? <span className="small muted">Upload it on YouTube as public or unlisted, then paste the link from its Share button.</span> : null}
              {!ownVideo && ytUrl && !youtubeId(ytUrl) ? <span className="small error">That doesn&apos;t look like a YouTube video link.</span> : null}
            </div>
          </div>
        ) : null}
        {platforms.includes("linkedin") ? <LinkedInAudience campaignId={campaignId} /> : null}
        {platforms.length > 1 ? (
          <p className="small muted" style={{ margin: "6px 0 0" }}>
            The budget is split {platforms.map((p) => `${Math.round(shareOf(platforms, p as PlatformKey) * 100)}% ${PLATFORM[p as PlatformKey]?.name ?? p}`).join(", ")}{platforms.includes("meta") ? ": Meta brings most property leads" : ""}.
          </p>
        ) : null}
        {listingId && !info.hasMapPin ? <p className="small muted" style={{ margin: "6px 0 0" }}>Tip: <Link href={`/listings/${listingId}/edit`}>add a map pin to the listing</Link> so the ads reach people around the property, not the whole city.</p> : null}
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: "0 0 12px" }}>
        <legend className="small" style={{ fontWeight: 800, marginBottom: 6 }}>2. Budget and days</legend>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <label className="small">Total ad budget (₹)<br />
            <input type="number" min={info.minBudgetInr} step={500} value={budget} onChange={(e) => setBudget(Math.max(Number(e.target.value) || 0, 0))} style={{ width: 160 }} /></label>
          <label className="small">Days<br />
            <input type="number" min={3} max={90} value={nDays} onChange={(e) => setDays(Math.min(Math.max(Number(e.target.value) || 3, 3), 90))} style={{ width: 90 }} /></label>
          <span className="small muted" style={{ alignSelf: "flex-end", paddingBottom: 8 }}>≈ {rs((budget * 100) / Math.max(nDays, 1))} a day</span>
        </div>
      </fieldset>

      {youTubeOnly && ownVideo ? null : <fieldset style={{ border: 0, padding: 0, margin: "0 0 12px" }}>
        <legend className="small" style={{ fontWeight: 800, marginBottom: 6 }}>3. Photos for the ads <span className="muted" style={{ fontWeight: 400 }}>(2 or more make a swipeable carousel)</span></legend>
        {info.photos.length ? (
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {info.photos.map((ph) => {
              const on = picked.includes(ph.id);
              return (
                <button key={ph.id} type="button" aria-pressed={on} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== ph.id) : p.length >= 6 ? p : [...p, ph.id]))}
                  style={{ position: "relative", width: 86, height: 64, borderRadius: 10, overflow: "hidden", padding: 0, border: on ? "3px solid var(--vio)" : "1.5px solid var(--line)", background: "var(--chip)", opacity: on ? 1 : .65 }}>
                  {ph.thumb ? <img src={ph.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span>{ph.kind === "video" ? "🎬" : "📷"}</span>}
                  {on ? <span style={{ position: "absolute", top: 2, right: 4, color: "#fff", fontWeight: 800, textShadow: "0 1px 3px #000" }}>{picked.indexOf(ph.id) + 1}</span> : null}
                </button>
              );
            })}
          </div>
        ) : <p className="small error">{listingId ? "The listing has no photos yet — add some below." : "Add a photo or video below."}</p>}

        {showUploader ? (
          <div style={{ marginTop: 10 }}>
            <MediaUploader items={uploads} onChange={setUploads} max={10} accept="image/*,video/*" category="photo"
              title="Add photos for the ads" hint="Drag files here, or tap to choose" />
            {attaching ? <p className="small muted" style={{ margin: "4px 0 0" }}>Attaching to the listing…</p> : null}
          </div>
        ) : (
          <button type="button" className="btn btn-g sm" style={{ marginTop: 8 }} onClick={() => setShowUploader(true)}>+ Add photos</button>
        )}
      </fieldset>}

      <div style={{ background: "var(--soft)", borderRadius: 12, padding: "10px 12px", marginBottom: 10 }}>
        <div className="spread small"><span>Ad budget</span><b>{rs(budget * 100)}</b></div>
        {info.feePct ? <div className="spread small"><span>Topsqill service fee ({info.feePct}%, charged only on what's spent)</span><b>{rs(budget * info.feePct)}</b></div> : null}
        <div className="spread" style={{ borderTop: "1px solid var(--line)", marginTop: 6, paddingTop: 6 }}><b>Set aside from your wallet</b><b>{rs(holdPaise)}</b></div>
        <div className="spread small muted"><span>Your wallet</span><span>{rs(info.wallet.balancePaise)} available{info.wallet.heldPaise ? ` · ${rs(info.wallet.heldPaise)} set aside for other campaigns` : ""}</span></div>
        <p className="small muted" style={{ margin: "6px 0 0" }}>You're charged only for what the ads actually spend. Whatever isn't spent comes back to your wallet when the campaign ends, or straight away if it isn't approved.</p>
      </div>

      {short > 0 ? (
        <p className="small" style={{ margin: "0 0 10px" }}>
          You need {rs(short)} more. <Link className="btn btn-o sm" href={`/wallet?add=${Math.ceil(short / 100)}&back=/campaigns/${campaignId}`}>Add money</Link>
        </p>
      ) : null}
      <label className="row small" style={{ gap: 8, marginBottom: 10, alignItems: "flex-start" }}>
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
        <span>I confirm {listingId ? "the listing's details are true, I may advertise this property" : "this ad's details are true"}, and {rs(holdPaise)} can be set aside from my wallet for these ads.</span>
      </label>
      <button className="btn btn-ai" disabled={!!busy || !agree || short > 0 || !platforms.length || !sending.length || info.problems.length > 0}
        onClick={() => act("submit", { platforms, budgetInr: budget, days: nDays, mediaIds: sending, ...(ownVideo ? { youtubeMediaId: ownVideo } : onYouTube ? { youtubeUrl: ytUrl.trim() } : {}) })}>
        {busy === "submit" ? "Sending…" : s === "rejected" ? "Send for review again" : "Send for review"}
      </button>
      {!busy && (blockers.length) ? (
        <p className="small muted" style={{ marginTop: 8 }}>Can&apos;t send yet: {blockers.join(" ")}</p>
      ) : null}
      {error ? <p className="error small" role="alert" style={{ marginTop: 8 }}>{error}</p> : null}
    </section>
  );
}
