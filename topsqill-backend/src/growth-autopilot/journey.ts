/**
 * The "Build with AI" pipeline for one business, research to launch, as steps a person can follow:
 * where the build is now and what each step produced. It ends at launch; after that each campaign
 * is watched and optimised on its own (its campaign page). Pure: the service gathers the facts, this turns them into steps.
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
  /** The step a build in progress is on; null when nothing is being built. */
  stage: "strategy" | "ads" | "launch" | null;
  /** The last build stopped, and why. */
  failed: { note: string; at: string } | null;
  walletFreeInr: number;
  rivals: string[];
  research: { status: string; reason: string | null; at: string; opportunities: number; strategies: number; segments: number } | null;
  researchEveryDays: number;
  businessId: string;
  campaign: null | {
    id: string; name: string; status: string; budgetInr: number; spendInr: number; leads: number;
    launchedAt: string | null; endsAt: string | null; createdAt: string; autoOptimize: boolean;
    /** The days it was built for (not how long it ran), and why it ended, if it has. */
    days?: number | null; endReason?: string | null;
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


export function journeySteps(i: JourneyInput): { steps: JourneyStep[]; currentKey: string | null; headline: string } {
  const c = i.campaign;
  const live = c && ["active", "paused", "review", "scheduled"].includes(c.status);
  const steps: JourneyStep[] = [];

  // 1. Rivals
  steps.push({
    key: "rivals", title: "Watch your rivals",
    state: i.rivals.length ? "done" : "waiting",
    summary: i.rivals.length ? `Tracking ${i.rivals.length} rival${i.rivals.length > 1 ? "s" : ""}.` : "No rivals accepted yet: accept at least one on Market Intelligence → Competitors & ads.",
    facts: [], items: i.rivals,
    link: { label: "Market Intelligence: competitors", href: "/competitive-intelligence?tab=rivals" },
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
    link: { label: "Market Intelligence: gaps & strategy", href: "/competitive-intelligence?tab=strategy" },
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
  const days = c?.days || (c?.launchedAt && c.endsAt ? Math.max(1, Math.round((new Date(c.endsAt).getTime() - new Date(c.launchedAt).getTime()) / DAY)) : null);
  steps.push({
    key: "money", title: "Set money aside",
    state: c && c.status !== "draft" ? "done" : "todo",
    summary: c && c.status !== "draft" ? `${inr(c.budgetInr)} set aside${days ? ` for ${days} days (about ${inr(c.budgetInr / days)} a day)` : ""}.` : "You choose the budget and days when you build.",
    facts: [{ label: "Wallet free", value: inr(i.walletFreeInr) }],
    link: { label: "Wallet", href: "/wallet" },
  });

  // 6. Launch: the build's last step. Only a review can hold it; after launch the campaign runs on
  // its own (AI optimisation, results, rejected-ad rewrites), shown on its own campaign page.
  const ads = c?.delivery?.ads ?? [];
  const approved = ads.filter((a) => a.status === "ACTIVE").length;
  const rejected = ads.filter((a) => a.status === "DISAPPROVED").length;
  const inReview = ads.filter((a) => /PENDING|IN_PROCESS|REVIEW/.test(a.status)).length;
  const sent = !!c && !!c.launchedAt && c.status !== "review" && c.status !== "draft";
  steps.push({
    key: "meta", title: "Launch on Facebook and Instagram",
    state: !c || c.status === "draft" ? "todo" : c.status === "review" || (sent && inReview && !approved) ? "active" : sent ? "done" : "active",
    summary: !c || c.status === "draft" ? "Launched as soon as the money is set aside."
      : c.status === "completed" ? `Launched${c.launchedAt ? ` ${day(c.launchedAt)}` : ""}; ended${c.endsAt ? ` ${day(c.endsAt)}` : ""}${c.endReason ? ` (${c.endReason.replace(/^Ended by you$/, "ended by you").replace(/\.$/, "")})` : ""}.`
      : c.status === "review" ? "Waiting for Topsqill's review; it goes to Meta the moment it's approved."
      : !sent ? "Sending to Meta…"
      : inReview && !approved ? `Launched. Meta is reviewing the ads (usually within 24 hours); they start showing once approved.`
      : ads.length ? `Launched: ${approved} ad${approved === 1 ? "" : "s"} running${inReview ? `, ${inReview} in Meta's review` : ""}${rejected ? `, ${rejected} turned down and being rewritten` : ""}.`
      : "Launched. Meta's review status shows after the next check (within the hour).",
    facts: [
      ...(c?.launchedAt ? [{ label: "Launched", value: day(c.launchedAt) }] : []),
      ...(c?.endsAt ? [{ label: c.status === "completed" ? "Ended" : "Runs until", value: day(c.endsAt) }] : []),
    ],
    items: ads.filter((a) => a.issues.length).flatMap((a) => a.issues),
    at: c?.launchedAt ?? null,
    link: c && sent ? { label: "Open the campaign: optimisation and results →", href: `/campaigns/${c.id}` } : undefined,
  });

  // A build in progress: steps before its stage are done, its stage is active.
  if (i.stage) {
    const order = ["strategy", "ads", "money", "meta"];
    const at = i.stage === "launch" ? 2 : order.indexOf(i.stage);
    order.forEach((k, n) => {
      const st = steps.find((x) => x.key === k)!;
      st.state = n < at ? "done" : n === at ? "active" : "todo";
      if (n >= at) { st.summary = n === at ? "Working on it now…" : "Next."; st.facts = []; st.items = undefined; st.link = k === "money" ? st.link : undefined; }
    });
    if (i.stage === "launch") steps.find((x) => x.key === "meta")!.state = "active";
  }
  // The last build stopped: say so on the step it was building.
  else if (i.failed) {
    const st = steps.find((x) => x.key === "strategy")!;
    st.state = "waiting"; st.summary = i.failed.note; st.at = i.failed.at;
  }

  const current = steps.find((x) => x.state === "waiting") ?? steps.find((x) => x.state === "active") ?? null;
  const headline = i.stage ? `Building your campaign: ${current?.title.toLowerCase() ?? "working"}…`
    : i.failed ? "The last build stopped."
    : current?.key === "meta" ? (c?.status === "review" ? "Built. Waiting for review." : "Built and launched. Meta is reviewing the ads.")
    : c && !live ? `The last build${c.launchedAt ? ` (launched ${day(c.launchedAt)})` : ""} has ended. Ready to build another.`
    : c && sent ? `Built and launched${c.launchedAt ? ` on ${day(c.launchedAt)}` : ""}. It now runs and optimises on its own.`
    : "Ready to build a campaign.";
  return { steps, currentKey: current?.key ?? null, headline };
}
