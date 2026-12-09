"use client";

import { useState } from "react";

export type Performance = {
  days: { day: string; spendPaise: number; impressions: number; clicks: number; leads: number; platforms: Record<string, { spendPaise: number; leads: number }> }[];
  breakdowns: Record<string, { platform: string; value: string; spendPaise: number; impressions: number; clicks: number; leads: number; cplPaise: number | null; ctr: number | null }[]>;
  /** Splits the ad platform refused at the last refresh, with its reason. */
  missing?: Record<string, string>;
  syncedAt: string | null;
  spanDays: number;
};

const rs = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
const DIM_LABEL: Record<string, string> = { ad: "Text version", age: "Age", gender: "Gender", placement: "Placement", region: "Region", device: "Device", hour: "Hour of day" };
const PLACEMENT: Record<string, string> = {
  feed: "Feed", story: "Stories", instagram_stories: "Stories", facebook_reels: "Reels", instagram_reels: "Reels", reels: "Reels",
  marketplace: "Marketplace", video_feeds: "Video feeds", right_hand_column: "Right column", instream_video: "In-stream video",
  search: "Search results", explore: "Explore", explore_home: "Explore home", profile_feed: "Profile feed", an_classic: "Audience Network",
};
function nice(dim: string, v: string) {
  if (dim === "placement") {
    const [pub, pos] = v.split(" · ");
    const name = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
    return `${name(pub ?? "")} · ${PLACEMENT[pos ?? ""] ?? name(pos ?? "")}`;
  }
  if (dim === "gender") return v === "male" ? "Men" : v === "female" ? "Women" : "Unknown";
  return v.charAt(0).toUpperCase() + v.slice(1);
}
const shortDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** One measure as thin daily bars, with a hover readout of the whole day. */
function DayBars({ title, days, value, format, hover, onHover }: {
  title: string; days: Performance["days"]; value: (d: Performance["days"][number]) => number; format: (n: number) => string;
  hover: number | null; onHover: (i: number | null) => void;
}) {
  const W = 600, H = 110, top = 6;
  const max = Math.max(...days.map(value), 1);
  const slot = W / days.length;
  const bw = Math.max(Math.min(slot - 2, 18), 2);
  const total = days.reduce((a, d) => a + value(d), 0);
  return (
    <div>
      <div className="spread" style={{ alignItems: "baseline" }}>
        <h3 style={{ fontSize: 14 }}>{title}</h3>
        <span className="small muted">{format(total)} in {days.length} day{days.length === 1 ? "" : "s"}</span>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
        <span className="muted" style={{ fontSize: 11, minWidth: 34, textAlign: "right" }}>{format(max)}</span>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label={`${title}, ${days.length} days`} onMouseLeave={() => onHover(null)} style={{ display: "block", flex: 1, minWidth: 0 }}>
          <line x1={0} x2={W} y1={H} y2={H} stroke="var(--line)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          {days.map((d, i) => {
            const h = (value(d) / max) * (H - top);
            const x = i * slot + (slot - bw) / 2;
            return (
              <g key={d.day} onMouseEnter={() => onHover(i)}>
                <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
                {h > 0 ? <rect x={x} y={H - h} width={bw} height={h} rx={Math.min(3, bw / 2)} fill="var(--vio)" opacity={hover == null || hover === i ? 1 : 0.35} /> : null}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="spread muted" style={{ fontSize: 11, marginLeft: 40, marginTop: 3 }}>
        <span>{shortDay(days[0].day)}</span><span>{shortDay(days[days.length - 1].day)}</span>
      </div>
    </div>
  );
}

/**
 * Real day-by-day results from Meta and Google and the all-time split by audience slice,
 * as synced every 15 minutes (the split every 6 hours).
 */
export function CampaignPerformance({ data }: { data: Performance }) {
  const dims = Object.keys(data.breakdowns).sort((a, b) => Object.keys(DIM_LABEL).indexOf(a) - Object.keys(DIM_LABEL).indexOf(b));
  const [dim, setDim] = useState(dims[0] ?? "");
  const [hover, setHover] = useState<number | null>(null);
  const days = data.days;

  if (!days.length && !dims.length) {
    return (
      <section className="card pad" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 17, marginBottom: 6 }}>Day by day</h2>
        <p className="muted small">Results per day, and which ages, places and placements bring the cheapest leads, show here once the ads are running and the first sync has come back (within 15 minutes).</p>
      </section>
    );
  }

  const d = hover != null ? days[hover] : null;
  const rows = data.breakdowns[dim] ?? [];
  const maxSpend = Math.max(...rows.map((r) => r.spendPaise), 1);
  return (
    <section className="card pad" style={{ marginBottom: 16 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
        <h2 style={{ fontSize: 17 }}>Day by day</h2>
        <span className="small muted">From Facebook, Instagram and Google{data.syncedAt ? ` · updated ${new Date(data.syncedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : ""}</span>
      </div>

      {days.length ? (
        <>
          <div style={{ minHeight: 22, margin: "8px 0 2px" }} className="small" aria-live="polite">
            {d ? <><b>{shortDay(d.day)}</b> · spend {rs(d.spendPaise)} · {d.leads} lead{d.leads === 1 ? "" : "s"}{d.leads ? ` · ${rs(d.spendPaise / d.leads)} per lead` : ""} · {d.clicks.toLocaleString("en-IN")} clicks · {d.impressions.toLocaleString("en-IN")} views</>
              : <span className="muted">Point at a day to see its numbers.</span>}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 18 }}>
            <DayBars title="Spend per day" days={days} value={(x) => x.spendPaise} format={rs} hover={hover} onHover={setHover} />
            <DayBars title="Leads per day" days={days} value={(x) => x.leads} format={(n) => String(Math.round(n))} hover={hover} onHover={setHover} />
          </div>
          <details style={{ marginTop: 10 }}>
            <summary className="small" style={{ cursor: "pointer", fontWeight: 700 }}>Show as a table</summary>
            <div style={{ overflowX: "auto", marginTop: 8 }}>
              <table className="small" style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr style={{ textAlign: "left", color: "var(--ink3)" }}><th>Day</th><th>Spend</th><th>Views</th><th>Clicks</th><th>Leads</th><th>Per lead</th></tr></thead>
                <tbody>
                  {[...days].reverse().map((x) => (
                    <tr key={x.day} style={{ borderTop: "1px solid var(--line)" }}>
                      <td>{shortDay(x.day)}</td><td>{rs(x.spendPaise)}</td><td>{x.impressions.toLocaleString("en-IN")}</td>
                      <td>{x.clicks.toLocaleString("en-IN")}</td><td>{x.leads}</td><td>{x.leads ? rs(x.spendPaise / x.leads) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : null}

      {dims.length ? (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>Who the ads reached (since launch)</h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }} role="tablist">
            {dims.map((k) => (
              <button key={k} role="tab" aria-selected={k === dim} className={k === dim ? "btn btn-ai" : "btn btn-o"} style={{ padding: "5px 12px", fontSize: 12.5 }} onClick={() => setDim(k)}>
                {DIM_LABEL[k] ?? k}
              </button>
            ))}
          </div>
          {Object.keys(data.missing ?? {}).length ? (
            <p className="small muted" style={{ margin: "0 0 8px" }}>
              Not available yet: {Object.keys(data.missing!).map((k) => DIM_LABEL[k] ?? k).join(", ")} (Meta didn&apos;t return it at the last refresh; it&apos;s asked for again every few hours).
            </p>
          ) : null}
          <div style={{ overflowX: "auto" }}>
            <table className="small" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr style={{ textAlign: "left", color: "var(--ink3)" }}><th>{DIM_LABEL[dim] ?? dim}</th><th style={{ width: "34%" }}>Spend</th><th>Leads</th><th>Per lead</th><th>Click rate</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.platform}:${r.value}`} style={{ borderTop: "1px solid var(--line)" }}>
                    <td style={{ padding: "6px 6px 6px 0" }}>{nice(dim, r.value)}</td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ display: "inline-block", height: 6, borderRadius: 3, background: "var(--vio)", width: `${Math.max((r.spendPaise / maxSpend) * 100, 2)}%`, maxWidth: 110 }} />
                        {rs(r.spendPaise)}
                      </div>
                    </td>
                    <td>{r.leads}</td>
                    <td>{r.cplPaise != null ? rs(r.cplPaise) : "—"}</td>
                    <td>{r.ctr != null ? `${(r.ctr * 100).toFixed(1)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
