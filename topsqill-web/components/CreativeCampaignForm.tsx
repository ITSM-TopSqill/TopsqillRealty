"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApi } from "@/lib/api";
import { inr } from "@/lib/format";
import { MediaUploader, type UploadedItem } from "./MediaUploader";
import { MediaSources } from "./MediaSources";
import { CreativeStudio } from "./CreativeStudio";
import { PlacesPicker, type PickedPlace } from "./PlacesPicker";

const GOALS = ["Qualified buyers", "Site visits", "Brand awareness", "Tenants"];
const BUDGETS = [15000, 30000, 50000, 100000];

/**
 * Builds a campaign straight from an uploaded photo ("creative") or video,
 * with no listing attached: you write the headline and text yourself, and
 * target a city instead of a listing's address. Used for an advertiser who
 * wants to run ads without first creating a listing.
 */
export function CreativeCampaignForm({ kind, businessId, defaultCity }: { kind: "creative" | "video"; businessId?: string; defaultCity?: string }) {
  const router = useRouter();
  const [uploads, setUploads] = useState<UploadedItem[]>([]);
  const [headline, setHeadline] = useState("");
  const [text, setText] = useState("");
  const [city, setCity] = useState(defaultCity ?? "");
  const [link, setLink] = useState("");
  const [extraPlaces, setExtraPlaces] = useState<PickedPlace[]>([]);
  const [excludePlaces, setExcludePlaces] = useState<PickedPlace[]>([]);
  const [goal, setGoal] = useState(GOALS[0]);
  const [budget, setBudget] = useState(30000);
  const [days, setDays] = useState(15);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [minBudget, setMinBudget] = useState(5000);
  const [studio, setStudio] = useState(false);
  const [incoming, setIncoming] = useState<{ id: number; files: File[] } | undefined>();
  const [added, setAdded] = useState("");
  useEffect(() => { clientApi<{ minCampaignInr: number }>("/v1/wallet/minimums").then((m) => setMinBudget(m.minCampaignInr)).catch(() => {}); }, []);

  const ready = uploads.filter((u) => u.status === "ready");
  const max = kind === "video" ? 1 : 6;

  async function build(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!ready.length) { setError(kind === "video" ? "Add a video." : "Add a photo or a video."); return; }
    if (ready.filter((u) => u.media?.kind === "video" || /\.(mp4|mov|webm)$/i.test(u.name)).length > 1) { setError("Use one video per campaign."); return; }
    if (!headline.trim()) { setError("Give the ad a headline."); return; }
    if (!city.trim()) { setError("Choose a city to target."); return; }
    if (budget < minBudget) { setError(`The minimum budget is ${inr(minBudget)}.`); return; }
    setBusy(true);
    try {
      const c = await clientApi<{ id: string }>("/v1/campaigns", {
        method: "POST",
        body: {
          businessId, budgetInr: budget, days, goal, mediaIds: ready.map((u) => u.mediaId),
          headline: headline.trim(), text: text.trim() || undefined, city: city.trim(), link: link.trim() || undefined,
          extraPlaces: extraPlaces.length ? extraPlaces : undefined, excludePlaces: excludePlaces.length ? excludePlaces : undefined,
        },
      });
      router.push(`/campaigns/${c.id}`);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <>
      <form className="card pad" onSubmit={build}>
      <div className="field">
        <label>{kind === "video" ? "Video for the ad" : "Photos or a video for the ad"}</label>
        <MediaSources social={kind === "video"} room={max - uploads.length} have={uploads.map((u) => u.mediaId)} uploads={kind === "video" ? ["video"] : ["image", "video"]}
          onAdd={(added) => setUploads((prev) => [...prev, ...added.filter((a) => !prev.some((x) => x.mediaId === a.mediaId))].slice(0, max))} />
        {(
          studio ? (
            <div style={{ margin: "8px 0 10px" }}>
              <CreativeStudio businessId={businessId} headline={headline} text={text} videoOnly={kind === "video"} onClose={() => { setStudio(false); setAdded(""); }}
                onVideo={(item) => {
                  if (uploads.some((u) => u.media?.kind === "video" || /\.(mp4|mov|webm)$/i.test(u.name))) return "The ad already has a video. Remove it first.";
                  if (uploads.length >= max) return "The ad is full. Remove a photo first.";
                  setUploads((prev) => [...prev, item]);
                  setAdded("Video added to the ad below.");
                }}
                onAdd={(file) => {
                  if (uploads.length >= max) { setAdded(`The ad already has ${max} photos. Remove one first.`); return; }
                  setIncoming((x) => ({ id: (x?.id ?? 0) + 1, files: [file] }));
                  setAdded("Added to the ad below. Change the design and add another version, or close the studio.");
                }} />
              {added ? <p className="small" style={{ color: "var(--grn)", marginTop: 6 }}>{added}</p> : null}
            </div>
          ) : (
            <button type="button" className="cs-open" onClick={() => setStudio(true)}>
              <span>{kind === "video" ? "🎬" : "🎨"}</span>
              <span><b>{kind === "video" ? "Create a video" : "Create a creative"}</b><small>{kind === "video" ? "No video yet? Make one from AI pictures or your photo, with your headline and number." : "Make the picture with AI or use your photo, then add your headline, colours and button. Make a video from it too."}</small></span>
              <span className="cs-go">Start →</span>
            </button>
          )
        )}
        <MediaUploader items={uploads} onChange={setUploads} max={max} incoming={incoming}
          accept={kind === "video" ? "video/*" : "image/*,video/*"}
          category={kind === "video" ? "video" : undefined}
          title={kind === "video" ? "Add a video" : "Add photos or a video"}
          hint="Drag it here, or tap to choose" />
        {kind === "creative" ? <p className="muted small" style={{ marginTop: 4 }}>Several photos become a swipeable carousel. With a video, the ad plays the video and the first photo is its cover.</p> : null}
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="headline">Headline</label>
        <input id="headline" maxLength={60} value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Your family's next home is here" />
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="text">Ad text (optional)</label>
        <textarea id="text" rows={2} maxLength={400} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="Tell people what you're advertising" />
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="city">City to target</label>
        <input id="city" maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bengaluru" />
      </div>

      <div style={{ marginTop: 12 }}>
        <PlacesPicker label="Also target these areas (optional)" hint="Add specific localities beyond the city above." value={extraPlaces} onChange={setExtraPlaces} />
      </div>
      <div style={{ marginTop: 12 }}>
        <PlacesPicker label="Don't show ads in these areas (optional)" value={excludePlaces} onChange={setExcludePlaces} />
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="link">Where the ad should send people (optional)</label>
        <input id="link" type="url" maxLength={300} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://your-site.com" />
        <p className="muted small" style={{ marginTop: 4 }}>Leave blank to send people to your Topsqill profile instead.</p>
      </div>

      <div className="field" style={{ marginTop: 12 }}><label>Goal</label>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {GOALS.map((g) => <button type="button" key={g} className={`chip ${goal === g ? "on" : ""}`} aria-pressed={goal === g} onClick={() => setGoal(g)}>{g}</button>)}
        </div>
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="budget">Total budget</label>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {BUDGETS.map((b) => <button type="button" key={b} className={`chip ${budget === b ? "on" : ""}`} aria-pressed={budget === b} onClick={() => setBudget(b)}>{inr(b)}</button>)}
          <input type="number" min={minBudget} step={minBudget < 1000 ? 100 : 1000} value={budget} onChange={(e) => setBudget(Number(e.target.value))} style={{ width: 140 }} />
        </div>
        <p className="muted small" style={{ marginTop: 4 }}>Minimum {inr(minBudget)}</p>
      </div>

      <div className="field" style={{ marginTop: 12 }}><label htmlFor="days">Run for {days} days ({inr(Math.round(budget / Math.max(days, 1)))} a day)</label>
        <input id="days" type="range" min={3} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ accentColor: "#7B3DFF" }} />
      </div>

      {error ? <p className="error" style={{ marginTop: 10 }}>{error}</p> : null}
      <button className="btn btn-ai" style={{ width: "100%", height: 48, marginTop: 16, fontSize: 16 }} disabled={busy}>
        {busy ? "Building…" : "✨ Build my campaign"}
      </button>
      </form>
    </>
  );
}
