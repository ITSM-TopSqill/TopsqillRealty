"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api";
import { useChoice, useUses } from "./PlatformChoice";

type Cr = { headlines?: string[]; primaryTexts?: string[]; cta?: string | null; googleAd?: { headlines: string[]; descriptions: string[] } };
// Meta's own lead-form buttons, used until the campaign says which buttons fit its ads.
const PROPERTY_CTAS = ["Book now", "Learn more", "Get quote", "Apply now", "Sign up", "Get offer", "Subscribe", "Download"];

/**
 * Edit the ad text and see it as people will: an Instagram / Facebook feed
 * ad and a Google search ad, updating as you type, with the platforms'
 * length limits counted. Saving keeps the edits on the campaign.
 */
export function AdStudio({ campaignId, creatives, media = [], advertiser, instagram, link, ctaOptions, ctaCurrent }: {
  campaignId: string; creatives: Cr; link: string;
  /** The Facebook Page the ads run under, and its Instagram handle. */
  advertiser: string; instagram?: string | null;
  /** The campaign's photos and video, as the ads use them: a video plays (first photo is its cover); several photos are a carousel. */
  media?: { kind: "image" | "video"; url: string }[];
  /** Meta's own buttons for this kind of ad (enquiry forms allow fewer), the one suiting the business first. */
  ctaOptions?: string[];
  /** The saved button under the name Meta shows it (older campaigns saved Topsqill's own wording). */
  ctaCurrent?: string;
}) {
  const CTAS = ctaOptions?.length ? ctaOptions : PROPERTY_CTAS;
  const [h1, setH1] = useState(creatives.headlines?.[0] ?? "");
  const [h2, setH2] = useState(creatives.headlines?.[1] ?? "");
  const [text, setText] = useState(creatives.primaryTexts?.[0] ?? "");
  const [cta, setCta] = useState(creatives.cta && CTAS.includes(creatives.cta) ? creatives.cta : ctaCurrent && CTAS.includes(ctaCurrent) ? ctaCurrent : CTAS[0]);
  const [gh, setGh] = useState<string[]>([0, 1, 2].map((i) => creatives.googleAd?.headlines?.[i] ?? ""));
  const [gd, setGd] = useState(creatives.googleAd?.descriptions?.[0] ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const dirty = () => state !== "idle" && setState("idle");
  // Mirrors the launch: a video makes a video ad; otherwise one photo, or a carousel of up to 10.
  const video = media.find((m) => m.kind === "video") ?? null;
  const pics = media.filter((m) => m.kind === "image").slice(0, 10);
  const [slide, setSlide] = useState(0);
  const at = Math.min(slide, Math.max(pics.length - 1, 0));

  async function save() {
    setState("saving"); setError("");
    try {
      await clientApi(`/v1/campaigns/${campaignId}/creatives`, { method: "PATCH", body: {
        headlines: [h1, h2, ...(creatives.headlines?.slice(2) ?? [])].filter(Boolean),
        primaryTexts: [text, ...(creatives.primaryTexts?.slice(1) ?? [])].filter(Boolean),
        cta, googleHeadlines: [...gh, ...(creatives.googleAd?.headlines?.slice(3) ?? [])].filter(Boolean),
        googleDescriptions: [gd, ...(creatives.googleAd?.descriptions?.slice(1) ?? [])].filter(Boolean),
      } });
      setState("saved");
    } catch (e) { setError((e as Error).message); setState("error"); }
  }

  const count = (v: string, max: number) => <span className="small" style={{ color: v.length > max ? "var(--red, #d33)" : "var(--ink3)" }}>{v.length}/{max}</span>;
  const field = (id: string, label: string, v: string, set: (s: string) => void, max: number, rows = 1) => (
    <div key={id} className="field" style={{ marginTop: 8 }}>
      <label htmlFor={id} className="spread"><span>{label}</span>{count(v, max)}</label>
      {rows > 1
        ? <textarea id={id} autoComplete="off" rows={rows} value={v} maxLength={max + 40} onChange={(e) => { set(e.target.value); dirty(); }} />
        : <input id={id} autoComplete="off" value={v} maxLength={max + 20} onChange={(e) => { set(e.target.value); dirty(); }} />}
    </div>
  );
  // Only what the ticked platforms show.
  const meta = useUses("meta"), linkedin = useUses("linkedin"), google = useUses("google"), youtube = useUses("youtube");
  const choice = useChoice()?.choice;
  const feed = meta || linkedin;
  const ytId = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(choice?.youtubeLink?.trim() ?? "")?.[1];
  const ytSrc = choice?.youtubeVideo ?? (ytId ? null : video?.url ?? null);
  const host = link.replace(/^https?:\/\//, "").split("/")[0];

  return (
    <section className="card pad" style={{ marginBottom: 16 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ fontSize: 18, margin: 0 }}>✏️ Ad studio · live preview</h2>
        <div className="row" style={{ gap: 8 }}>
          {state === "saved" ? <span className="small" style={{ color: "var(--vio)", fontWeight: 700 }}>✓ Saved</span> : null}
          <button type="button" className="btn btn-p sm" onClick={save} disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save changes"}</button>
        </div>
      </div>
      {error ? <p className="small error">{error}</p> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 18, marginTop: 10, alignItems: "start" }}>
        <div>
          {feed || youtube ? <>
          <b className="small">{[meta && "Instagram and Facebook", linkedin && "LinkedIn", youtube && "YouTube"].filter(Boolean).join(" · ")}</b>
          {field("ad-h1", "Headline", h1, setH1, 40)}
          {feed ? field("ad-h2", "Second line", h2, setH2, 40) : null}
          {field("ad-text", feed ? "Primary text" : "Description", text, setText, 280, 4)}
          </> : null}
          {meta ? <>
          <div className="field" style={{ marginTop: 8 }}><label htmlFor="ad-cta">Button</label>
            {/* autoComplete off: a reload must not let the browser put an old choice back in the box while the preview shows the saved one. */}
            <select id="ad-cta" autoComplete="off" value={cta} onChange={(e) => { setCta(e.target.value); dirty(); }}>{CTAS.map((c) => <option key={c}>{c}</option>)}</select>
            <p className="muted small" style={{ marginTop: 4 }}>Meta's own buttons for this kind of ad, shown exactly as people will see them.</p>
          </div>
          </> : null}
          {google ? <>
          <b className="small" style={{ display: "block", marginTop: 14 }}>Google search</b>
          {gh.map((g, i) => field(`ad-gh${i}`, `Headline ${i + 1}`, g, (v) => setGh((xs) => xs.map((x, j) => (j === i ? v : x))), 30))}
          {field("ad-gd", "Description", gd, setGd, 90, 2)}
          </> : null}
        </div>

        <div className="col" style={{ gap: 14 }}>
          {/* Feed ad, as on Instagram / Facebook */}
          {feed ? (
          <div style={{ border: "1px solid var(--line)", borderRadius: 14, overflow: "hidden", background: "var(--card)", maxWidth: 380 }} aria-label="Instagram and Facebook preview">
            <div className="row" style={{ gap: 8, padding: "10px 12px" }}>
              <span style={{ width: 30, height: 30, borderRadius: "50%", background: "linear-gradient(135deg,#7B3DFF,#E5487A)", color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 800 }}>{advertiser[0]}</span>
              <div style={{ lineHeight: 1.1 }}><b className="small">{advertiser}</b><div className="small muted" style={{ fontSize: 11 }}>Sponsored{instagram ? ` · @${instagram} on Instagram` : ""}</div></div>
            </div>
            <div style={{ aspectRatio: "1", position: "relative", background: !video && pics[at] ? `center/cover no-repeat url(${pics[at].url})` : "linear-gradient(135deg,#1F1D33,#3A2E7A 55%,#2F6FD0)" }}>
              {video ? (
                <video src={video.url} poster={pics[0]?.url} muted loop autoPlay playsInline controls aria-label="The ad's video"
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", background: "#000" }} />
              ) : null}
              {!video && pics.length > 1 ? (
                <>
                  <button type="button" aria-label="Previous photo" disabled={at === 0} onClick={() => setSlide(at - 1)} style={arrow("left")}>‹</button>
                  <button type="button" aria-label="Next photo" disabled={at >= pics.length - 1} onClick={() => setSlide(at + 1)} style={arrow("right")}>›</button>
                  <span className="small" style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,.6)", color: "#fff", borderRadius: 8, padding: "1px 7px", fontSize: 11 }}>{at + 1}/{pics.length}</span>
                </>
              ) : null}
              {/* A video ad shows the video as it is (headline sits below), so nothing covers it or its controls. */}
              <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "40px 14px 12px", background: "linear-gradient(transparent, rgba(0,0,0,.72))", color: "#fff", pointerEvents: "none", display: video ? "none" : undefined }}>
                <b style={{ font: '800 20px/1.15 "Bricolage Grotesque",system-ui,sans-serif', display: "block" }}>{h1 || "Your headline"}</b>
                <span className="small" style={{ opacity: .92 }}>{h2}</span>
              </div>
            </div>
            <div className="spread" style={{ padding: "10px 12px", borderBottom: "1px solid var(--line)", gap: 8 }}>
              <span className="small" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span className="muted" style={{ fontSize: 11 }}>{host.toUpperCase()}</span><br /><b>{h1 || "Your headline"}</b></span>
              <span style={{ background: "#0866FF", color: "#fff", fontWeight: 700, fontSize: 13, padding: "7px 12px", borderRadius: 8, whiteSpace: "nowrap" }}>{cta}</span>
            </div>
            <p className="small" style={{ margin: 0, padding: "10px 12px", whiteSpace: "pre-wrap" }}><b>{advertiser}</b> {text || h1 || "Your primary text appears here."}</p>
          </div>
          ) : null}

          {/* Google search ad */}
          {google ? (
          <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 14, background: "var(--card)", maxWidth: 520 }} aria-label="Google search preview">
            <div className="small" style={{ fontWeight: 700 }}>Sponsored</div>
            <div className="small muted">{host}</div>
            <div style={{ color: "#1A0DAB", fontSize: 18, margin: "2px 0", lineHeight: 1.3 }}>{gh.filter(Boolean).join(" | ") || "Your Google headlines"}</div>
            <div className="small" style={{ color: "#4D5156" }}>{gd || "Your description appears here."}</div>
          </div>
          ) : null}

          {youtube ? (
            <div style={{ border: "1px solid var(--line)", borderRadius: 14, overflow: "hidden", background: "var(--card)", maxWidth: 380 }} aria-label="YouTube preview">
              {ytSrc ? <video src={ytSrc} controls muted playsInline preload="metadata" style={{ width: "100%", maxHeight: 420, background: "#000", display: "block" }} />
                : ytId ? <img src={`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`} alt="The YouTube video" style={{ width: "100%", display: "block" }} />
                : <div className="small" style={{ aspectRatio: "16/9", display: "grid", placeItems: "center", background: "#0f0f0f", color: "#fff", padding: 12, textAlign: "center" }}>Choose the video in “Run these ads” above</div>}
              <div style={{ padding: "10px 12px" }}>
                <b style={{ display: "block", lineHeight: 1.3 }}>{h1 || "Your headline"}</b>
                <div className="small muted" style={{ margin: "2px 0" }}>{text}</div>
                <div className="small"><b>Sponsored</b> · {advertiser} · {host}</div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

const arrow = (side: "left" | "right"): React.CSSProperties => ({
  position: "absolute", top: "50%", [side]: 8, transform: "translateY(-50%)", width: 30, height: 30, borderRadius: "50%",
  border: 0, background: "rgba(255,255,255,.9)", color: "#1F1D33", fontSize: 20, lineHeight: "28px", cursor: "pointer", zIndex: 1,
});
