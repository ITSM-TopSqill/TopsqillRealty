/** Shapes returned by the Topsqill.ai API, kept in one place. */

export type Media = { id: string; kind: string; status: string; label?: string | null; group?: string | null; urls?: Record<string, string>; blurhash?: string | null };

export type PersonCard = {
  id: string; name: string; type: string; headline?: string | null;
  city?: string | null; kycVerified?: boolean; reraVerified?: boolean; avatarMediaId?: string | null;
};

export type Listing = {
  id: string; title: string; purpose: "sale" | "rent"; kind: string;
  bhk?: number | null; areaSqft?: number | null; priceInr?: number | null;
  city: string; locality: string; possession?: string | null; furnishing?: string | null;
  facing?: string | null; description?: string | null; amenities?: string[]; usps?: string[];
  verified?: boolean; viewCount?: number; publishedAt?: string | null;
  coverMediaId?: string | null; cover?: Media | null; media?: Media[];
  owner?: PersonCard | null; ownerId?: string;
  projectSourceId?: string | null; reraNumber?: string | null;
  status?: "draft" | "pending" | "active" | "sold" | "archived" | "rejected";
  /** The admin review: approved, changes (fix and resubmit) or rejected, with what the owner is told. */
  reviewDecision?: "approved" | "changes" | "rejected" | null; reviewReasons?: string[]; reviewNote?: string | null;
  reviewedAt?: string | null; submittedAt?: string | null; inReview?: boolean;
  lat?: number | null; lng?: number | null; videoUrl?: string | null; tourUrl?: string | null; sourceUrl?: string | null;
  previousPriceInr?: number | null; priceDroppedAt?: string | null; locationExact?: boolean;
  /** Real rooms and sizes AI read from the owner's uploaded floor plan, or null until that's done. */
  floorplanData?: import("./floorplan").FloorPlanExtraction | null;
};

export type Paged<T> = { items: T[]; nextCursor: string | null };

export type Post = {
  id: string; authorId: string; kind: string; body: string; refId?: string | null;
  likeCount: number; commentCount: number; repostCount: number; createdAt: string;
  author?: PersonCard | null; media?: Media[]; likedByMe?: boolean;
  /** A repost carries the original post (null when the original was removed). */
  repostOfId?: string | null; repostOf?: Post | null;
  /** What a listing, requirement or job post is about, shown as a card. */
  ref?: PostRef;
};

export type PublicBusinessListing = {
  id: string; name: string; fieldGroup: string; fields: Record<string, unknown>; description: string | null;
  createdAt: string; businessId: string; businessName: string; industryId: string; summary: string; cover?: Media | null;
};

export type PublicBusiness = { id: string; name: string; industryId: string; industryLabel: string; cover?: Media | null };

export type PostRef =
  | { type: "listing"; id: string; title: string; purpose: "sale" | "rent"; kind: string; bhk?: number | null; areaSqft?: number | null; priceInr?: number | null;
      city: string; locality: string; status: string; possession?: string | null; verified?: boolean; cover?: Media | null }
  | { type: "requirement"; id: string; purpose: "sale" | "rent"; kind: string; bhk?: number | null; city: string; localities: string[];
      minPrice?: number | null; maxPrice?: number | null; timeline?: string | null; status: string; matchCount: number }
  | { type: "job"; id: string; title: string; company: string; city: string; locality?: string | null; status: string; employment: string; workMode: string;
      salaryMin?: string | null; salaryMax?: string | null; expMin: number; expMax: number }
  | { type: "business_listing"; id: string; name: string; fieldGroup: string; status: string; businessId: string; businessName: string; summary: string }
  | { type: "business_requirement"; id: string; sector: string; city?: string | null; minBudgetInr?: number | null; maxBudgetInr?: number | null;
      timeline?: string | null; status: string; summary: string };

export type Requirement = {
  id: string; purpose: "sale" | "rent"; kind: string; bhk?: number | null;
  city: string; localities: string[]; minPrice?: number | null; maxPrice?: number | null;
  timeline?: string | null; needsLoan?: boolean; matchCount: number; createdAt: string;
  minArea?: number | null; note?: string | null; status?: "active" | "matched" | "closed";
  userId?: string; userName?: string; userType?: string; userHeadline?: string | null;
  expiresAt?: string | null; expired?: boolean;
};

export type PublicBusinessRequirement = {
  id: string; sector: string; fieldGroup: string; fields: Record<string, unknown>; summary: string;
  city?: string | null; minBudgetInr?: number | null; maxBudgetInr?: number | null; timeline?: string | null;
  note?: string | null; status: string; createdAt: string;
  industryId?: string | null; area?: string | null; expiresAt?: string; expired?: boolean;
};

export type Lead = {
  id: string; name: string; phone?: string | null; email?: string | null;
  stage: string; score: number; qualified: boolean; source: string;
  listingId?: string | null; listingTitle?: string | null; locality?: string | null; businessId?: string | null;
  budgetMax?: number | null; note?: string | null; createdAt: string; lastActivityAt?: string | null;
  activities?: { id: string; kind: string; body?: string | null; createdAt: string }[];
  /** Set when the lead's gone quiet: an AI-drafted nudge, ready to review and send. */
  followupDraft?: string | null; followupRemindedAt?: string | null;
};

export type Conversation = {
  id: string; peer: PersonCard | null; lastMessageAt?: string | null;
  lastMessagePreview?: string | null; lastSenderId?: string | null; unread: number;
};

export type Message = {
  id: string; conversationId: string; senderId: string; body?: string | null;
  mediaIds?: string[]; media?: Media[]; readAt?: string | null; createdAt: string;
};

export type Job = {
  id: string; title: string; company: string; category: string; city: string;
  locality?: string | null; employment: string; workMode: string; openings: number;
  expMin: number; expMax: number; salaryMin?: string | null; salaryMax?: string | null;
  incentives: boolean; skills: string[]; summary?: string | null;
  responsibilities: string[]; requirements: string[]; applicantCount: number; createdAt: string;
  ownerId?: string; status?: "draft" | "open" | "paused" | "closed";
  businessId?: string | null; business?: { id: string; name: string; status: string; cover?: Media | null } | null;
};

export type Notification = {
  id: string; kind: string; title: string; body?: string | null;
  targetType?: string | null; targetId?: string | null; readAt?: string | null; createdAt: string;
};

export type MyListing = {
  id: string; title: string; status: string; purpose: "sale" | "rent"; kind: string;
  bhk?: number | null; areaSqft?: number | null; priceInr?: number | null;
  city: string; locality: string; viewCount: number; leadCount: number;
  possession?: string | null; cover?: Media | null; ownerId?: string; publishedAt?: string | null;
};

export type CampaignPlan = {
  personas: { name: string; share: number; why: string; signals: string[] }[];
  pincodes: { pin: string; area: string; tier: string; reason: string }[];
  radiusKm: number; intentKeywords: string[]; negativeKeywords: string[]; exclusions: string[];
  languages: string[]; channels: { channel: string; budgetPct: number; format: string }[];
  schedule: string; qualification: { questions: string[]; otp: boolean; bot: boolean; minScore: number };
  compliance: string[];
};

export type CampaignCreatives = {
  headlines?: string[]; primaryTexts?: string[]; hinglish?: string;
  carousel?: { title: string; sub: string }[]; reel?: { caption: string; sub: string }[];
  googleAd?: { headlines: string[]; descriptions: string[] }; whatsappTemplate?: string; cta?: string | null;
};

export type Campaign = {
  id: string; name: string; goal: string; budgetInr: number; days: number; status: string;
  /** Ads Manager style settings for Facebook/Instagram (null = recommended defaults). */
  advanced?: import("@/components/AdvancedSettings").Advanced | null;
  /** True when it advertises property (Meta's housing rules may apply). */
  property?: boolean;
  /** Set only for a listing-less campaign ("From Creative" / "From Video"). */
  city?: string | null; link?: string | null;
  listingId?: string | null; plan?: CampaignPlan | null; creatives?: CampaignCreatives | null;
  /** The business it's for, and (for anything other than a property) which of its listings. */
  businessId?: string | null; businessListingId?: string | null;
  business?: { id: string; name: string; industryLabel: string | null } | null;
  /** Ad buttons that fit the business's industry. */
  ctaOptions?: string[];
  /** The saved button, under the name Meta shows it. */
  ctaCurrent?: string;
  forecast?: { reach: number; clicks: number; leads: number; qualified: number; qualifiedRatePct: number; costPerLead: number; costPerQualifiedLead: number } | null;
  spendInr: number; leadsCount: number; qualifiedCount: number; launchedAt?: string | null; createdAt: string;
  clicksCount?: number; impressionsCount?: number;
};

export type Differentiator = {
  id: string; name: string; category: string; description: string;
  reliability: "high" | "medium" | "low"; confidence: "high" | "medium" | "low";
  source: string; restrictions: string;
  valueType: "enum" | "boolean" | "number" | "string";
  operators: ("eq" | "neq" | "gte" | "lte" | "in" | "not_in" | "contains")[];
  enumValues?: string[];
};

export type AdLibraryResult = {
  pageName: string; headline: string | null; body: string | null; linkCaption: string | null;
  platforms: string[]; firstSeenAt: string | null; lastSeenAt: string | null;
  stillRunning: boolean; daysObserved: number | null; snapshotUrl: string | null;
};
export type PatternSummary = { available: true; text: string } | { available: false; reason: string };

export type CompetitorCategory = "direct" | "indirect" | "substitute" | "emerging" | "premium" | "price_focused" | "market_leader" | "regional";

export type Competitor = {
  id: string; name: string; website: string | null; category: CompetitorCategory;
  status: "suggested" | "accepted" | "rejected"; source: "manual" | "ai";
  rationale: string | null; notes: string | null; createdAt: string;
};

export type CompetitorCreativeAnalysis = {
  id: string; competitorId: string | null; searchTerms: string; adCount: number;
  visualStrategy: string; copyStrategy: string; commercialStrategy: string;
  classification: string[]; confidence: "low" | "medium" | "high";
  inputSource: "meta_api" | "manual"; createdAt: string;
};

export type MarketGapOpportunity = {
  id: string; observation: string; evidence: string; opportunity: string; businessRelevance: string;
  suggestedCampaign: string; suggestedCreative: string; suggestedAudience: string;
  confidence: "low" | "medium" | "high"; risk: string; validationExperiment: string;
};
export type MarketGapAnalysis = {
  id: string; businessId: string | null; competitorIds: string[];
  opportunities: MarketGapOpportunity[]; decisions: Record<string, "approved" | "rejected">; createdAt: string;
};

export type CompetitiveStrategyItem = {
  id: string; template: string; label: string; rationale: string; positioning: string;
  targetSegment: string; keyMessage: string; differentiation: string; risk: string;
  confidence: "low" | "medium" | "high";
};
export type CompetitiveStrategyBatch = {
  id: string; businessId: string | null; competitorIds: string[]; marketGapAnalysisId: string | null;
  strategies: CompetitiveStrategyItem[]; decisions: Record<string, "approved" | "rejected">; createdAt: string;
};

export type CreativeConcept = {
  id: string; angle: string; headlines: string[]; primaryTexts: string[]; ctaVariations: string[];
  visualConcept: string; videoConcept: string; carouselConcept: string; format: string;
  confidence: "low" | "medium" | "high";
};
export type CreativeConceptBatch = {
  id: string; label: string; marketGapAnalysisId: string | null; opportunityId: string | null;
  competitiveStrategyId: string | null; strategyItemId: string | null;
  concepts: CreativeConcept[]; decisions: Record<string, "approved" | "rejected">; createdAt: string;
};

export type AudienceSegmentHypothesis = {
  id: string; name: string; whyValuable: string; availableSignals: string; dataSource: string;
  providerCompatibility: string; audienceEstimate: string; confidence: "low" | "medium" | "high";
  restrictions: string; creativeRecommendation: string; testPlan: string;
};
export type AudienceStrategyBatch = {
  id: string; businessId: string; competitorIds: string[];
  segments: AudienceSegmentHypothesis[]; decisions: Record<string, "approved" | "rejected">; createdAt: string;
};

export type LandingPageAnalysis = {
  id: string; competitorId: string | null; url: string | null; pageTitle: string | null;
  headline: string; subheadline: string | null; keyMessages: string[]; offers: string[]; ctas: string[];
  trustSignals: string[]; pricingMentioned: string | null; formFields: string[];
  confidence: "low" | "medium" | "high"; inputSource: "fetched" | "manual"; createdAt: string;
};

export type AutonomousGrowthMode = "research_only" | "recommendations";
export type AutonomousGrowthConfig = { enabled: boolean; intervalDays: number; mode: AutonomousGrowthMode; lastRunAt: string | null };
export type AutonomousGrowthRun = {
  id: string; status: "completed" | "skipped" | "failed"; reason: string | null;
  opportunityCount: number; strategyCount: number; segmentCount: number; createdAt: string;
};

export type EvidenceSource = "publicly_observed" | "licensed_third_party" | "user_provided" | "first_party_observed" | "platform_reported" | "ai_inference";

export type AuditEntry = {
  id: string; kind: "creative_analysis" | "landing_page" | "market_gap" | "strategy" | "audience_strategy" | "creative_intelligence";
  createdAt: string; source: string; evidenceSource: EvidenceSource; summary: string; ageDays: number; stale: boolean;
};
export type CompetitorAuditTrail = { competitor: { id: string; name: string }; entries: AuditEntry[] };

export type PerformanceLearningSummary = {
  ownPerformance: { campaignsWithRealData: number; totalLeads: number; totalQualified: number; totalSpendInr: number };
  evidenceBySource: Record<EvidenceSource, { count: number; label: string }>;
  principle: string;
};

export type CreativeIntelligenceCategory =
  | "creative_similarity" | "overused_message" | "missing_benefit" | "weak_hook"
  | "missing_format" | "unclear_cta" | "missing_proof" | "new_opportunity";

export type CreativeIntelligenceFinding = {
  id: string; category: CreativeIntelligenceCategory; observation: string; evidence: string;
  recommendation: string; confidence: "low" | "medium" | "high"; risk: string;
};
export type CreativeIntelligenceBatch = {
  id: string; campaignIds: string[]; competitorIds: string[];
  findings: CreativeIntelligenceFinding[]; decisions: Record<string, "approved" | "rejected">; createdAt: string;
};

export type ModuleTally = { batches: number; total: number; approved: number; rejected: number; pending: number };

export type CompetitiveDashboard = {
  competitors: { total: number; accepted: number; suggested: number; rejected: number };
  creativeAnalyses: { total: number; recent: CompetitorCreativeAnalysis[] };
  landingPageAnalyses: { total: number; recent: LandingPageAnalysis[] };
  marketGaps: ModuleTally;
  strategies: ModuleTally;
  concepts: ModuleTally;
  audienceStrategies: ModuleTally;
  creativeIntelligence: ModuleTally;
  campaigns: { total: number; fromConcepts: number } | { available: false; reason: string };
};

export type Project = {
  id: string; ownerId: string; sourceUrl?: string | null; name: string; builder?: string | null;
  city: string; locality: string; reraNumber?: string | null; status: string; possession?: string | null;
  acres?: string | null; towers?: number | null; floors?: number | null; units?: number | null;
  openArea?: number | null; paymentPlan?: string | null; facing: string[]; amenities: string[]; specs: string[];
  configs: { bhk: number; sbua: number; carpet: number; price: number; estimated?: boolean }[];
  nearby: { name: string; km: number; icon: string }[]; usps: string[];
  summary?: string | null; verdict?: string | null;
  risk?: { score: number; level: string; factors: { label: string; level: string; note: string }[] } | null;
  priceEstimated: boolean; aiSource: string; published: boolean; createdAt: string;
};
