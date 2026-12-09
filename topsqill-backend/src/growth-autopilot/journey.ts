/**
 * Autopilot's journey for one business, as steps a person can follow: where it is now, and what
 * each step produced. Pure: the service gathers the facts, this turns them into steps.
 */
export type StepState = "done" | "active" | "waiting" | "todo";
export type JourneyStep = {
  key: string;
  title: string;
  state: StepState;
  summary: string;
  facts: { label: string; value: string }[];
  items?: string[];
  at?: string | null;
  link?: { label: string; href: string };
};

export type JourneyInput = {
  now: Date;
  enabled: boolean;
  monthlyInr: number;
  days: number;
  committedInr: number;
  walletFreeInr: number;
  rivals: string[];
  research: { status: string; reason: string | null; at: string; opportunities: number; strategies: number; segments: number } | null;
  researchEveryDays: number;
  /** The latest "waiting" note autopilot left, if it's stuck before a campaign exists. */
  waiting: { kind: string; note: string; at: string } | null;
  businessId: string;
  campaign: null | {
    id: string; name: string; status: string; budgetInr: number; spendInr: number; leads: number;
    launchedAt: string | null; endsAt: string | null; createdAt: string; autoOptimize: boolean;
    strategy: { label: string; rationale?: string; keyMessage?: string; targetSegment?: string; confidence?: string } | null;
    concept: { angle: string; format?: string; visualConcept?: string } | null;
    headlines: string[]; primaryTexts: string[];
    delivery: null | { status: string; impressions: number; reach: number | null; clicks: number; ads: { status: string; issues: string[] }[]; checkedAt: string | null };
    changes: { kind: string; note: string; ok: boolean; at: string }[];
    changeCount: number;
  };
};

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const DAY = 86_400_000;
const day = (d: string | Date) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** Which step a "waiting" note blocks. */
const WAIT_STEP: Record<string, string> = {
  needs_rivals: "rivals", no_strategy: "strategy", no_concept: "ads", needs_photos: "ads",
  waiting_budget: "money", waiting_wallet: "money",
};

export function journeySteps(i: JourneyInput): { steps: JourneyStep[]; currentKey: string | null; headline: string } {
  const c = i.campaign;
  const live = c && ["active", "paused", "review", "scheduled"].includes(c.status);
  const steps: JourneyStep[] = [];

  // 1. Rivals
  steps.push({
    key: "rivals", title: "Watch your rivals",
    state: i.rivals.length ? "done" : "waiting",
    summary: i.rivals.length ? `Tracking ${i.rivals.length} rival${i.rivals.length > 1 ? "s" : ""}.` : "No rivals accepted yet: accept at least one on Competitive Intelligence.",
    facts: [], items: i.rivals,
    link: { label: "Competitive Intelligence", href: "/competitive-intelligence" },
  });

  // 2. Research
  const nextResearch = i.research ? new Date(new Date(i.research.at).getTime() + i.researchEveryDays * DAY) : null;
  steps.push({
    key: "research", title: "Research the market",
    state: i.research?.status === "completed" ? "done" : i.rivals.length ? "active" : "todo",
    summary: i.research
      ? i.research.status === "completed"
        ? `Found ${i.research.opportunities} market gaps, ${i.research.strategies} strategies and ${i.research.segments} audience ideas.`
        : `Last run ${i.research.status}: ${i.research.reason ?? "no reason given"}.`
      : "The first research run hasn't happened yet; it starts within minutes of switching on.",
    facts: [
      ...(i.research ? [{ label: "Last run", value: day(i.research.at) }] : []),
      ...(nextResearch ? [{ label: "Next run", value: day(nextResearch) }] : []),
    ],
    at: i.research?.at ?? null,
    link: { label: "Market Gap & Strategy", href: "/market-strategy" },
  });

  // 3. Strategy
  steps.push({
    key: "strategy", title: "Pick a strategy",
    state: c?.strategy ? "done" : "todo",
    summary: c?.strategy ? c.strategy.label : "Picked when the next campaign is built: the best-supported strategy not used yet.",
    facts: c?.strategy ? [
      ...(c.strategy.targetSegment ? [{ label: "For", value: c.strategy.targetSegment }] : []),
      ...(c.strategy.keyMessage ? [{ label: "Message", value: c.strategy.keyMessage }] : []),
      ...(c.strategy.confidence ? [{ label: "Confidence", value: c.strategy.confidence }] : []),
    ] : [],
    items: c?.strategy?.rationale ? [c.strategy.rationale] : undefined,
  });

  // 4. Ads
  steps.push({
    key: "ads", title: "Write the ads",
    state: c?.headlines.length ? "done" : "todo",
    summary: c?.headlines.length ? `${c.headlines.length} headline${c.headlines.length > 1 ? "s" : ""} and ${c.primaryTexts.length} text${c.primaryTexts.length > 1 ? "s" : ""}${c.concept ? `, angle: ${c.concept.angle.replace(/[.\s]+$/, "")}` : ""}.` : "Written from the strategy once it's picked.",
    facts: c?.concept?.format ? [{ label: "Format", value: c.concept.format }] : [],
    items: c ? [...c.headlines.map((h, n) => `Version ${n + 1}: ${h}`), ...c.primaryTexts.map((t, n) => `Text ${n + 1}: ${t}`)] : undefined,
  });

  // 5. Money
  const left = Math.max(0, i.monthlyInr - i.committedInr);
  steps.push({
    key: "money", title: "Set money aside",
    state: c && c.status !== "draft" ? "done" : "todo",
    summary: c && c.status !== "draft" ? `${inr(c.budgetInr)} set aside for ${i.days} days (about ${inr(c.budgetInr / i.days)} a day).` : `Next campaign: up to ${inr(Math.min(left, i.monthlyInr * i.days / 30))} from what's left this month.`,
    facts: [
      { label: "Monthly limit", value: `${inr(i.committedInr)} of ${inr(i.monthlyInr)} used` },
      { label: "Wallet free", value: inr(i.walletFreeInr) },
    ],
    link: { label: "Wallet", href: "/wallet" },
  });

  // 6. Meta
  const ads = c?.delivery?.ads ?? [];
  const approved = ads.filter((a) => a.status === "ACTIVE").length;
  const rejected = ads.filter((a) => a.status === "DISAPPROVED").length;
  const inReview = ads.filter((a) => /PENDING|IN_PROCESS|REVIEW/.test(a.status)).length;
  const launched = !!c?.delivery && ["live", "paused"].includes(c.delivery.status);
  steps.push({
    key: "meta", title: "Launch on Meta",
    state: !c || c.status === "draft" ? "todo" : c.status === "review" ? "active" : launched ? (inReview ? "active" : "done") : "active",
    summary: !c || c.status === "draft" ? "Launched on Facebook and Instagram once the money is set aside."
      : c.status === "review" ? "Waiting for Topsqill's review."
      : launched ? `${approved} ad${approved === 1 ? "" : "s"} running${inReview ? `, ${inReview} in Meta's review` : ""}${rejected ? `, ${rejected} turned down (being rewritten)` : ""}.`
      : `Sending to Meta (${c.delivery?.status ?? "starting"}).`,
    facts: [
      ...(c?.launchedAt ? [{ label: "Launched", value: day(c.launchedAt) }] : []),
      ...(c?.endsAt ? [{ label: "Ends", value: day(c.endsAt) }] : []),
    ],
    items: ads.filter((a) => a.issues.length).flatMap((a) => a.issues),
    at: c?.launchedAt ?? null,
  });

  // 7. Optimise
  steps.push({
    key: "optimise", title: "Optimise every hour",
    state: launched && c?.status === "active" ? "active" : c?.status === "completed" ? "done" : "todo",
    summary: launched ? (c!.changeCount ? `${c!.changeCount} change${c!.changeCount > 1 ? "s" : ""} made so far.` : "Watching; no change needed yet (Meta's learning phase comes first).") : "Starts once the ads are live.",
    facts: c?.delivery?.checkedAt ? [{ label: "Last check", value: new Date(c.delivery.checkedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) }] : [],
    items: c?.changes.map((x) => `${day(x.at)}: ${x.note}`),
  });

  // 8. Results
  const d = c?.delivery;
  const cpl = c && c.leads ? c.spendInr / c.leads : null;
  steps.push({
    key: "results", title: "Bring enquiries",
    state: !launched ? "todo" : c!.leads ? "done" : "active",
    summary: !launched ? "Results show here once the ads run." : c!.leads ? `${c!.leads} enquir${c!.leads > 1 ? "ies" : "y"} for ${inr(c!.spendInr)}.` : `No enquiries yet; ${inr(c!.spendInr)} spent.`,
    facts: launched && d ? [
      { label: "Spent", value: `${inr(c!.spendInr)} of ${inr(c!.budgetInr)}` },
      { label: "Seen", value: `${d.impressions.toLocaleString("en-IN")} times${d.reach ? ` by ${d.reach.toLocaleString("en-IN")} people` : ""}` },
      { label: "Clicks", value: d.clicks.toLocaleString("en-IN") },
      { label: "Enquiries", value: String(c!.leads) },
      ...(cpl ? [{ label: "Per enquiry", value: inr(cpl) }] : []),
    ] : [],
    link: c ? { label: "Open the campaign", href: `/campaigns/${c.id}` } : undefined,
  });

  // 9. Next
  const daysIn = c?.launchedAt ? Math.floor((i.now.getTime() - new Date(c.launchedAt).getTime()) / DAY) : 0;
  steps.push({
    key: "next", title: "Decide what's next",
    state: c?.status === "completed" ? "done" : "todo",
    summary: !c ? "After each campaign, autopilot starts the next one with a fresh angle."
      : c.status === "completed" ? "This campaign ended; the next one starts on the next pass."
      : `Day ${Math.min(daysIn + 1, i.days)} of ${i.days}. If there's still no enquiry after 7 days and 40% of the budget is spent, it ends early and tries a new angle; otherwise it runs to ${c.endsAt ? day(c.endsAt) : "the end"} and the next starts.`,
    facts: [],
  });

  // Where it's stuck, if a note says so and no campaign is running.
  if (!live && i.waiting) {
    const s = steps.find((x) => x.key === (WAIT_STEP[i.waiting!.kind] ?? ""));
    if (s) { s.state = "waiting"; s.summary = i.waiting.note; s.at = i.waiting.at; }
  }
  // Without a running campaign, the steps after research describe the NEXT campaign.
  if (!live && c) {
    for (const k of ["strategy", "ads", "money", "meta", "optimise", "results"]) {
      const s = steps.find((x) => x.key === k)!;
      if (s.state !== "waiting") s.state = "todo";
    }
  }
  if (!i.enabled) for (const s of steps) if (s.state === "active" || s.state === "waiting") s.state = "todo";

  const current = steps.find((s) => s.state === "waiting") ?? steps.find((s) => s.state === "active") ?? steps.find((s) => s.state === "todo") ?? null;
  const headline = !i.enabled ? "Autopilot is off."
    : current?.state === "waiting" ? `Waiting at "${current.title}".`
    : current ? `Now: ${current.title.toLowerCase()}.` : "All steps done.";
  return { steps, currentKey: i.enabled ? current?.key ?? null : null, headline };
}
