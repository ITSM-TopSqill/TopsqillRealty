/** The Market Intelligence page's sections (?tab=), shared by the page (server) and its tabs (browser). */
export const MARKET_TABS = [
  { id: "overview", label: "Overview" },
  { id: "radar", label: "Competitors" },
  { id: "ads", label: "Their ads" },
  { id: "landing", label: "Their landing pages" },
  { id: "strategy", label: "Gaps & strategy" },
  { id: "listings", label: "Listings" },
  { id: "campaigns", label: "Campaign experiments" },
  { id: "alerts", label: "Monitoring & alerts" },
  { id: "history", label: "Research history" },
] as const;
export type MarketTab = (typeof MARKET_TABS)[number]["id"];

/** Older links named the sections differently. */
const ALIAS: Record<string, MarketTab> = { rivals: "radar", competitors: "radar" };
export const marketTab = (t?: string): MarketTab => ALIAS[t ?? ""] ?? MARKET_TABS.find((x) => x.id === t)?.id ?? "overview";
