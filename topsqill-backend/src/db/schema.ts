/**
 * Topsqill.ai database schema (Phase 0 + core of Phase 1).
 *
 * Design rules used throughout:
 *  - IDs are UUIDv7 (time-ordered), generated in the app, so new rows land together in indexes.
 *  - Counters (likes, comments, connections) are stored on the row, never counted live.
 *  - Every index below exists because a real screen needs it.
 *  - Media files live in Cloud Storage; only small records are kept here.
 */
import { pgTable, text, varchar, integer, bigint, boolean, timestamp, jsonb, index, uniqueIndex, primaryKey, pgEnum, doublePrecision, smallint, date, numeric } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const profileType = pgEnum("profile_type", ["buyer", "seller", "dealer", "builder"]);
export const userStatus = pgEnum("user_status", ["pending", "active", "suspended", "removed"]);
export const listingStatus = pgEnum("listing_status", ["draft", "pending", "active", "sold", "archived", "rejected"]);
export const purposeEnum = pgEnum("purpose", ["sale", "rent"]);
export const mediaKind = pgEnum("media_kind", ["image", "video", "model3d", "document"]);
export const mediaStatus = pgEnum("media_status", ["uploading", "processing", "ready", "failed", "blocked"]);
export const connStatus = pgEnum("connection_status", ["pending", "accepted", "ignored"]);
export const postKind = pgEnum("post_kind", ["update", "listing", "requirement", "project", "job", "insight", "business_listing", "business_requirement"]);

/* ------------------------------ users & profiles ------------------------------ */

export const users = pgTable("users", {
  id: varchar("id", { length: 36 }).primaryKey(),
  phone: varchar("phone", { length: 16 }),                        // E.164, e.g. +919355135887; null for email-only members
  email: varchar("email", { length: 160 }),
  // True only once the member proved they own the address with a code.
  // Only verified addresses can be used to sign in, and each one only once.
  emailVerified: boolean("email_verified").notNull().default(false),
  name: varchar("name", { length: 120 }).notNull(),
  type: profileType("type").notNull().default("buyer"),
  status: userStatus("status").notNull().default("pending"),
  isAdmin: boolean("is_admin").notNull().default(false),
  kycVerified: boolean("kyc_verified").notNull().default(false),
  reraNumber: varchar("rera_number", { length: 64 }),
  reraVerified: boolean("rera_verified").notNull().default(false),
  city: varchar("city", { length: 80 }),
  localities: jsonb("localities").$type<string[]>().notNull().default(sql`'[]'::jsonb`),   // areas served
  specialties: jsonb("specialties").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  interests: jsonb("interests").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  headline: varchar("headline", { length: 160 }),
  about: text("about"),
  agency: varchar("agency", { length: 160 }),
  yearsExperience: smallint("years_experience"),
  avatarMediaId: varchar("avatar_media_id", { length: 36 }),
  coverMediaId: varchar("cover_media_id", { length: 36 }),
  connectionCount: integer("connection_count").notNull().default(0),
  followerCount: integer("follower_count").notNull().default(0),
  listingCount: integer("listing_count").notNull().default(0),
  suspendedReason: varchar("suspended_reason", { length: 200 }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  // Alerts the member turned off, per channel: { email: { message: false }, push: {...} }. Unlisted kinds are on.
  alertPrefs: jsonb("alert_prefs").$type<AlertPrefs>().notNull().default(sql`'{}'::jsonb`),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  phoneUq: uniqueIndex("users_phone_uq").on(t.phone),
  emailVerifiedUq: uniqueIndex("users_email_verified_uq").on(sql`lower(${t.email})`).where(sql`${t.emailVerified}`),
  // "dealers in Gurgaon", newest first
  typeCityIdx: index("users_type_city_idx").on(t.type, t.city, t.createdAt.desc()).where(sql`${t.status} = 'active'`),
  // name search (trigram index is added in the SQL migration)
  nameIdx: index("users_name_idx").on(t.name),
}));

export const refreshTokens = pgTable("refresh_tokens", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),     // sha256, never the token itself
  device: varchar("device", { length: 160 }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  hashUq: uniqueIndex("refresh_token_hash_uq").on(t.tokenHash),
  userIdx: index("refresh_user_idx").on(t.userId, t.expiresAt),
}));

/* ---------------------------------- media ---------------------------------- */
// One row per uploaded file. Variants (sizes, HLS renditions, compressed 3D) are
// produced by background workers and listed in `variants`.

export const media = pgTable("media", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  kind: mediaKind("kind").notNull(),
  status: mediaStatus("status").notNull().default("uploading"),
  objectPath: text("object_path").notNull(),                      // path in the uploads bucket
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  bytes: bigint("bytes", { mode: "number" }),
  width: integer("width"),
  height: integer("height"),
  durationMs: integer("duration_ms"),
  blurhash: varchar("blurhash", { length: 64 }),                  // tiny preview shown instantly
  label: varchar("label", { length: 60 }),                        // "Exterior", "Swimming pool"
  groupName: varchar("group_name", { length: 24 }),               // exterior | interior | amenity | plan | other
  caption: varchar("caption", { length: 200 }),
  variants: jsonb("variants").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  adReview: jsonb("ad_review").$type<Record<string, unknown>>(),                // the AI's check for use in ads (autopilot)
  adReviewedAt: timestamp("ad_reviewed_at", { withTimezone: true }),
  error: text("error"),
  /** Where it came from: "upload" (device), "whatsapp" (sent to Topsqill's number) or "instagram" (the member's own account). */
  source: varchar("source", { length: 16 }),
  /** The copy on Topsqill's YouTube channel, for YouTube ads (uploaded once, reused). */
  youtubeVideoId: varchar("youtube_video_id", { length: 20 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  ownerSourceIdx: index("media_owner_source_idx").on(t.ownerId, t.source, t.createdAt.desc()),
  ownerIdx: index("media_owner_idx").on(t.ownerId, t.createdAt.desc()),
  statusIdx: index("media_status_idx").on(t.status).where(sql`${t.status} in ('uploading','processing')`),
}));

/* --------------------------------- listings --------------------------------- */

export const listings = pgTable("listings", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  /** The real estate business this property is listed under. */
  businessId: varchar("business_id", { length: 36 }),
  status: listingStatus("status").notNull().default("draft"),
  title: varchar("title", { length: 140 }).notNull(),
  purpose: purposeEnum("purpose").notNull().default("sale"),
  kind: varchar("kind", { length: 24 }).notNull(),                // Apartment | Villa | Plot | Office | Shop
  bhk: smallint("bhk"),
  areaSqft: integer("area_sqft"),
  priceInr: bigint("price_inr", { mode: "number" }),              // monthly rent when purpose = rent
  previousPriceInr: bigint("previous_price_inr", { mode: "number" }),  // the price before the last cut
  priceDroppedAt: timestamp("price_dropped_at", { withTimezone: true }), // "Price drop" badge for 30 days
  city: varchar("city", { length: 80 }).notNull(),
  locality: varchar("locality", { length: 120 }).notNull(),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  locationExact: boolean("location_exact").notNull().default(true),     // false: buyers see only the area
  // The latest admin review (see listing_reviews for the history).
  reviewDecision: varchar("review_decision", { length: 16 }),             // approved | changes | rejected
  reviewReasons: jsonb("review_reasons").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  reviewNote: text("review_note"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  possession: varchar("possession", { length: 32 }),
  furnishing: varchar("furnishing", { length: 32 }),
  facing: varchar("facing", { length: 40 }),
  description: text("description"),
  amenities: jsonb("amenities").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  usps: jsonb("usps").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  // The real 2D/3D/hologram layout, read by AI from the floor plan the owner
  // uploaded. Null until an owner uploads one and asks for it to be built.
  floorplanData: jsonb("floorplan_data"),
  coverMediaId: varchar("cover_media_id", { length: 36 }),
  projectId: varchar("project_id", { length: 36 }),
  projectSourceId: varchar("project_source_id", { length: 36 }),
  reraNumber: varchar("rera_number", { length: 64 }),
  videoUrl: text("video_url"),                                    // YouTube or Vimeo walkthrough
  tourUrl: text("tour_url"),                                      // Matterport, Kuula... 3D tour
  sourceUrl: text("source_url"),                                  // the page it was imported from
  verified: boolean("verified").notNull().default(false),
  hidden: boolean("hidden").notNull().default(false),
  viewCount: integer("view_count").notNull().default(0),
  saveCount: integer("save_count").notNull().default(0),
  leadCount: integer("lead_count").notNull().default(0),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  // the search screen: city + purpose + bhk + price, newest first, active only
  searchIdx: index("listings_search_idx")
    .on(t.city, t.purpose, t.bhk, t.priceInr, t.publishedAt.desc())
    .where(sql`${t.status} = 'active'`),
  localityIdx: index("listings_locality_idx").on(t.locality, t.purpose, t.publishedAt.desc()).where(sql`${t.status} = 'active'`),
  ownerIdx: index("listings_owner_idx").on(t.ownerId, t.createdAt.desc()),
  // keyset pagination for "newest listings"
  feedIdx: index("listings_published_idx").on(t.publishedAt.desc(), t.id.desc()).where(sql`${t.status} = 'active'`),
}));

export const listingMedia = pgTable("listing_media", {
  listingId: varchar("listing_id", { length: 36 }).notNull(),
  mediaId: varchar("media_id", { length: 36 }).notNull(),
  position: smallint("position").notNull().default(0),
}, (t) => ({
  pk: primaryKey({ columns: [t.listingId, t.mediaId] }),
  listingIdx: index("listing_media_idx").on(t.listingId, t.position),
}));

/* --------------------------------- network --------------------------------- */
// Both directions are stored, so "my connections" is always one index scan.

export type AlertPrefs = { email?: Record<string, boolean>; push?: Record<string, boolean>; whatsapp?: { lead?: boolean; reply?: boolean } };

/** A member who blocked another: neither can message, invite or see the other. */
export const userBlocks = pgTable("user_blocks", {
  blockerId: varchar("blocker_id", { length: 36 }).notNull(),
  blockedId: varchar("blocked_id", { length: 36 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.blockerId, t.blockedId] }),
  blockedIdx: index("user_blocks_blocked_idx").on(t.blockedId),
}));

export const connections = pgTable("connections", {
  userId: varchar("user_id", { length: 36 }).notNull(),
  peerId: varchar("peer_id", { length: 36 }).notNull(),
  status: connStatus("status").notNull().default("pending"),
  requestedBy: varchar("requested_by", { length: 36 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.userId, t.peerId] }),
  listIdx: index("connections_list_idx").on(t.userId, t.status, t.createdAt.desc()),
}));

export const follows = pgTable("follows", {
  followerId: varchar("follower_id", { length: 36 }).notNull(),
  targetId: varchar("target_id", { length: 36 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.followerId, t.targetId] }),
  targetIdx: index("follows_target_idx").on(t.targetId, t.createdAt.desc()),
}));

/* ----------------------------------- feed ----------------------------------- */

export const posts = pgTable("posts", {
  id: varchar("id", { length: 36 }).primaryKey(),
  authorId: varchar("author_id", { length: 36 }).notNull(),
  kind: postKind("kind").notNull().default("update"),
  body: text("body").notNull(),
  refId: varchar("ref_id", { length: 36 }),                       // listing / project / job this post is about
  mediaIds: jsonb("media_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  likeCount: integer("like_count").notNull().default(0),
  commentCount: integer("comment_count").notNull().default(0),
  repostCount: integer("repost_count").notNull().default(0),
  repostOfId: varchar("repost_of_id", { length: 36 }),            // a repost points at the original
  hidden: boolean("hidden").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  authorIdx: index("posts_author_idx").on(t.authorId, t.createdAt.desc()).where(sql`${t.hidden} = false`),
  recentIdx: index("posts_recent_idx").on(t.createdAt.desc(), t.id.desc()).where(sql`${t.hidden} = false`),
}));

export const postLikes = pgTable("post_likes", {
  postId: varchar("post_id", { length: 36 }).notNull(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.postId, t.userId] }) }));

export const postComments = pgTable("post_comments", {
  id: varchar("id", { length: 36 }).primaryKey(),
  postId: varchar("post_id", { length: 36 }).notNull(),
  authorId: varchar("author_id", { length: 36 }).notNull(),
  body: text("body").notNull(),
  hidden: boolean("hidden").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ postIdx: index("post_comments_idx").on(t.postId, t.createdAt.desc()) }));

/* ------------------------- requirements & matching ------------------------- */

export const requirementStatus = pgEnum("requirement_status", ["active", "matched", "closed"]);
export const reportStatus = pgEnum("report_status", ["open", "actioned", "dismissed"]);

export const requirements = pgTable("requirements", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  status: requirementStatus("status").notNull().default("active"),
  purpose: purposeEnum("purpose").notNull().default("sale"),
  kind: varchar("kind", { length: 24 }).notNull().default("Apartment"),
  bhk: smallint("bhk"),
  city: varchar("city", { length: 80 }).notNull(),
  localities: jsonb("localities").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  minPrice: bigint("min_price", { mode: "number" }),
  maxPrice: bigint("max_price", { mode: "number" }),
  minArea: integer("min_area"),
  timeline: varchar("timeline", { length: 32 }),
  needsLoan: boolean("needs_loan").notNull().default(false),
  note: text("note"),
  matchCount: integer("match_count").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull().default(sql`now() + interval '90 days'`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  cityIdx: index("requirements_city_idx").on(t.city, t.purpose, t.createdAt.desc()).where(sql`${t.status} = 'active'`),
  userIdx: index("requirements_user_idx").on(t.userId, t.createdAt.desc()),
}));

export const requirementMatches = pgTable("requirement_matches", {
  requirementId: varchar("requirement_id", { length: 36 }).notNull(),
  listingId: varchar("listing_id", { length: 36 }).notNull(),
  score: smallint("score").notNull(),
  notified: boolean("notified").notNull().default(false),
  offeredBy: varchar("offered_by", { length: 36 }),                // a dealer who offered this listing ("I have a match")
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.requirementId, t.listingId] }),
  bestIdx: index("requirement_matches_idx").on(t.requirementId, t.score.desc()),
}));

/** Every listing submission and the admin's decision on it. */
export const listingReviews = pgTable("listing_reviews", {
  id: varchar("id", { length: 36 }).primaryKey(),
  listingId: varchar("listing_id", { length: 36 }).notNull(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  status: varchar("status", { length: 16 }).notNull().default("pending"),   // pending | approved | changes | rejected
  checks: jsonb("checks").$type<{ id: string; label: string; ok: boolean; detail?: string }[]>().notNull().default(sql`'[]'::jsonb`),
  risk: varchar("risk", { length: 8 }),
  reasons: jsonb("reasons").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  note: text("note"),
  reviewerId: varchar("reviewer_id", { length: 36 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (t) => ({
  queueIdx: index("listing_reviews_queue_idx").on(t.status, t.createdAt),
  listingIdx: index("listing_reviews_listing_idx").on(t.listingId, t.createdAt.desc()),
}));

/** Who viewed a profile: one row per viewer per day. */
export const profileViews = pgTable("profile_views", {
  profileId: varchar("profile_id", { length: 36 }).notNull(),
  viewerId: varchar("viewer_id", { length: 36 }).notNull(),
  day: date("day").notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.profileId, t.viewerId, t.day] }),
  recentIdx: index("profile_views_recent_idx").on(t.profileId, t.day.desc()),
}));

export const savedItems = pgTable("saved_items", {
  userId: varchar("user_id", { length: 36 }).notNull(),
  itemType: varchar("item_type", { length: 16 }).notNull(),
  itemId: varchar("item_id", { length: 36 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.userId, t.itemType, t.itemId] }),
  listIdx: index("saved_items_idx").on(t.userId, t.itemType, t.createdAt.desc()),
}));

/* ------------------------------- moderation ------------------------------- */

export const reports = pgTable("reports", {
  id: varchar("id", { length: 36 }).primaryKey(),
  reporterId: varchar("reporter_id", { length: 36 }),
  targetType: varchar("target_type", { length: 16 }).notNull(),
  targetId: varchar("target_id", { length: 36 }).notNull(),
  reason: varchar("reason", { length: 60 }).notNull(),
  detail: text("detail"),
  status: reportStatus("status").notNull().default("open"),
  aiConfidence: smallint("ai_confidence"),
  aiReason: varchar("ai_reason", { length: 120 }),
  reviewedBy: varchar("reviewed_by", { length: 36 }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  openIdx: index("reports_open_idx").on(t.status, t.createdAt.desc()).where(sql`${t.status} = 'open'`),
  targetIdx: index("reports_target_idx").on(t.targetType, t.targetId),
}));

export const verifications = pgTable("verifications", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),
  documents: jsonb("documents").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  status: varchar("status", { length: 16 }).notNull().default("pending"),
  risk: varchar("risk", { length: 8 }),
  riskScore: smallint("risk_score"),
  aiChecks: jsonb("ai_checks").$type<{ label: string; ok: boolean }[]>(),
  aiNote: varchar("ai_note", { length: 300 }),
  note: text("note"),
  reviewedBy: varchar("reviewed_by", { length: 36 }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  queueIdx: index("verifications_queue_idx").on(t.status, t.createdAt),
  userIdx: index("verifications_user_idx").on(t.userId, t.createdAt.desc()),
}));

/* ------------------------------- messaging ------------------------------- */

export const leadStage = pgEnum("lead_stage", ["new", "contacted", "site_visit", "negotiation", "booked", "lost"]);
export const leadSource = pgEnum("lead_source", ["website", "meta", "google", "linkedin", "whatsapp", "portal_99acres", "portal_magicbricks", "portal_housing", "call", "topsqill", "manual", "other", "channel_partner"]);
export const notifKind = pgEnum("notif_kind", ["connection", "message", "lead", "match", "post", "comment", "system", "job", "listing", "campaign", "competitor"]);

export const conversations = pgTable("conversations", {
  id: varchar("id", { length: 36 }).primaryKey(),
  aId: varchar("a_id", { length: 36 }).notNull(),        // always the smaller of the two ids
  bId: varchar("b_id", { length: 36 }).notNull(),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  lastMessagePreview: varchar("last_message_preview", { length: 160 }),
  lastSenderId: varchar("last_sender_id", { length: 36 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pairUq: uniqueIndex("conversations_pair_uq").on(t.aId, t.bId),
  aIdx: index("conversations_a_idx").on(t.aId, t.lastMessageAt.desc()),
  bIdx: index("conversations_b_idx").on(t.bId, t.lastMessageAt.desc()),
}));

export const messages = pgTable("messages", {
  id: varchar("id", { length: 36 }).primaryKey(),
  conversationId: varchar("conversation_id", { length: 36 }).notNull(),
  senderId: varchar("sender_id", { length: 36 }).notNull(),
  body: text("body"),
  mediaIds: jsonb("media_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  refType: varchar("ref_type", { length: 16 }),
  refId: varchar("ref_id", { length: 36 }),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  convoIdx: index("messages_convo_idx").on(t.conversationId, t.createdAt.desc(), t.id.desc()),
  unreadIdx: index("messages_unread_idx").on(t.conversationId, t.senderId).where(sql`${t.readAt} is null`),
}));

export const notifications = pgTable("notifications", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  kind: notifKind("kind").notNull(),
  title: varchar("title", { length: 160 }).notNull(),
  body: varchar("body", { length: 300 }),
  actorId: varchar("actor_id", { length: 36 }),
  targetType: varchar("target_type", { length: 32 }),
  targetId: varchar("target_id", { length: 36 }),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  userIdx: index("notifications_user_idx").on(t.userId, t.createdAt.desc()),
  unreadIdx: index("notifications_unread_idx").on(t.userId).where(sql`${t.readAt} is null`),
}));

export const pushTokens = pgTable("push_tokens", {
  token: varchar("token", { length: 255 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  platform: varchar("platform", { length: 12 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ userIdx: index("push_tokens_user_idx").on(t.userId) }));

/* ------------------------------ leads & CRM ------------------------------ */

export const leads = pgTable("leads", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  assigneeId: varchar("assignee_id", { length: 36 }),
  name: varchar("name", { length: 120 }).notNull(),
  phone: varchar("phone", { length: 16 }),
  email: varchar("email", { length: 160 }),
  source: leadSource("source").notNull().default("other"),
  sourceDetail: varchar("source_detail", { length: 120 }),
  listingId: varchar("listing_id", { length: 36 }),
  // The business (and optionally its listing) the enquiry is for. NULL = the owner's real estate group,
  // which is every lead captured before businesses existed.
  businessId: varchar("business_id", { length: 36 }),
  businessListingId: varchar("business_listing_id", { length: 36 }),
  requirementId: varchar("requirement_id", { length: 36 }),
  stage: leadStage("stage").notNull().default("new"),
  score: smallint("score").notNull().default(50),
  scoreReason: varchar("score_reason", { length: 200 }),
  budgetMin: bigint("budget_min", { mode: "number" }),
  budgetMax: bigint("budget_max", { mode: "number" }),
  city: varchar("city", { length: 80 }),
  locality: varchar("locality", { length: 120 }),
  note: text("note"),
  qualified: boolean("qualified").notNull().default(false),
  otpVerified: boolean("otp_verified").notNull().default(false),
  externalId: varchar("external_id", { length: 120 }),
  /** The ad campaign that brought this lead, when it came from one. */
  campaignId: varchar("campaign_id", { length: 36 }),
  /** The ad platform that brought it (from the ad link), for comparing platforms. */
  adPlatform: varchar("ad_platform", { length: 12 }),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
  // Set by the worker when a lead has gone quiet: an AI-drafted nudge, ready
  // to review and send. Still fresh (not yet acted on) exactly while this is
  // >= lastActivityAt; any real activity moves lastActivityAt past it.
  followupDraft: text("followup_draft"),
  followupDraftChannel: varchar("followup_draft_channel", { length: 16 }),
  followupRemindedAt: timestamp("followup_reminded_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  boardIdx: index("leads_board_idx").on(t.ownerId, t.stage, t.createdAt.desc()),
  assigneeIdx: index("leads_assignee_idx").on(t.assigneeId, t.stage, t.createdAt.desc()),
  phoneIdx: index("leads_phone_idx").on(t.ownerId, t.phone),
  businessIdx: index("leads_business_idx").on(t.ownerId, t.businessId, t.stage, t.createdAt.desc()),
}));

export const leadActivities = pgTable("lead_activities", {
  id: varchar("id", { length: 36 }).primaryKey(),
  leadId: varchar("lead_id", { length: 36 }).notNull(),
  actorId: varchar("actor_id", { length: 36 }),
  kind: varchar("kind", { length: 24 }).notNull(),
  body: text("body"),
  meta: jsonb("meta").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ leadIdx: index("lead_activities_idx").on(t.leadId, t.createdAt.desc()) }));

export const leadSources = pgTable("lead_sources", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  /** The business its leads land on; NULL = the owner's real estate business (older sources). */
  businessId: varchar("business_id", { length: 36 }),
  source: leadSource("source").notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  ingestKey: varchar("ingest_key", { length: 48 }).notNull(),
  enabled: boolean("enabled").notNull().default(true),
  assignRule: varchar("assign_rule", { length: 24 }).notNull().default("owner"),
  lastEventAt: timestamp("last_event_at", { withTimezone: true }),
  leadCount: integer("lead_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  keyUq: uniqueIndex("lead_sources_key_uq").on(t.ingestKey),
  ownerIdx: index("lead_sources_owner_idx").on(t.ownerId, t.source),
  businessIdx: index("lead_sources_business_idx").on(t.ownerId, t.businessId),
}));

export const ingestEvents = pgTable("ingest_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  sourceId: varchar("source_id", { length: 36 }),
  status: varchar("status", { length: 16 }).notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>(),
  leadId: varchar("lead_id", { length: 36 }),
  error: varchar("error", { length: 300 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ sourceIdx: index("ingest_events_idx").on(t.sourceId, t.createdAt.desc()) }));

/* ------------------------- projects, jobs, campaigns ------------------------- */

export const jobStatus = pgEnum("job_status", ["draft", "open", "closed", "paused"]);
export const applicationStatus = pgEnum("application_status", ["applied", "viewed", "shortlisted", "rejected", "hired"]);
export const campaignStatus = pgEnum("campaign_status", ["draft", "scheduled", "active", "paused", "completed", "review", "rejected"]);

export const projects = pgTable("projects", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  businessId: varchar("business_id", { length: 36 }),
  sourceUrl: text("source_url"),
  name: varchar("name", { length: 160 }).notNull(),
  builder: varchar("builder", { length: 160 }),
  city: varchar("city", { length: 80 }).notNull(),
  locality: varchar("locality", { length: 120 }).notNull(),
  reraNumber: varchar("rera_number", { length: 64 }),
  status: varchar("status", { length: 24 }).notNull().default("Under construction"),
  possession: varchar("possession", { length: 32 }),
  acres: varchar("acres", { length: 12 }),
  towers: smallint("towers"),
  floors: smallint("floors"),
  units: integer("units"),
  openArea: smallint("open_area"),
  paymentPlan: varchar("payment_plan", { length: 40 }),
  facing: jsonb("facing").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  amenities: jsonb("amenities").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  specs: jsonb("specs").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  configs: jsonb("configs").$type<{ bhk: number; sbua: number; carpet: number; price: number; estimated?: boolean }[]>().notNull().default(sql`'[]'::jsonb`),
  nearby: jsonb("nearby").$type<{ name: string; km: number; icon: string }[]>().notNull().default(sql`'[]'::jsonb`),
  usps: jsonb("usps").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  summary: text("summary"),
  verdict: varchar("verdict", { length: 300 }),
  risk: jsonb("risk").$type<{ score: number; level: string; factors: { label: string; level: string; note: string }[] }>(),
  priceEstimated: boolean("price_estimated").notNull().default(false),
  aiSource: varchar("ai_source", { length: 16 }).notNull().default("rules"),
  published: boolean("published").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("projects_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

export const projectMedia = pgTable("project_media", {
  projectId: varchar("project_id", { length: 36 }).notNull(),
  mediaId: varchar("media_id", { length: 36 }).notNull(),
  position: smallint("position").notNull().default(0),
}, (t) => ({ pk: primaryKey({ columns: [t.projectId, t.mediaId] }) }));

export const jobs = pgTable("jobs", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  // The business hiring; NULL for a real estate dealer/builder posting under their own name.
  businessId: varchar("business_id", { length: 36 }),
  company: varchar("company", { length: 160 }).notNull(),
  title: varchar("title", { length: 120 }).notNull(),
  category: varchar("category", { length: 40 }).notNull(),
  employment: varchar("employment", { length: 24 }).notNull().default("Full-time"),
  workMode: varchar("work_mode", { length: 16 }).notNull().default("On-site"),
  city: varchar("city", { length: 80 }).notNull(),
  locality: varchar("locality", { length: 120 }),
  openings: smallint("openings").notNull().default(1),
  expMin: smallint("exp_min").notNull().default(0),
  expMax: smallint("exp_max").notNull().default(5),
  salaryMin: varchar("salary_min", { length: 12 }),
  salaryMax: varchar("salary_max", { length: 12 }),
  incentives: boolean("incentives").notNull().default(false),
  skills: jsonb("skills").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  summary: text("summary"),
  responsibilities: jsonb("responsibilities").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  requirements: jsonb("requirements").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  status: jobStatus("status").notNull().default("open"),
  applicantCount: integer("applicant_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  searchIdx: index("jobs_search_idx").on(t.city, t.category, t.createdAt.desc()).where(sql`${t.status} = 'open'`),
  ownerIdx: index("jobs_owner_idx").on(t.ownerId, t.createdAt.desc()),
}));

export const jobApplications = pgTable("job_applications", {
  id: varchar("id", { length: 36 }).primaryKey(),
  jobId: varchar("job_id", { length: 36 }).notNull(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  note: text("note"),
  phone: varchar("phone", { length: 16 }),
  email: varchar("email", { length: 160 }),
  yearsExperience: smallint("years_experience"),
  noticePeriod: varchar("notice_period", { length: 24 }),
  matchScore: smallint("match_score"),
  status: applicationStatus("status").notNull().default("applied"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  jobIdx: index("job_applications_job_idx").on(t.jobId, t.createdAt.desc()),
  userIdx: index("job_applications_user_idx").on(t.userId, t.createdAt.desc()),
}));

export const campaigns = pgTable("campaigns", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  /** The business this campaign promotes, and (for a non-property business) which of its listings. */
  businessId: varchar("business_id", { length: 36 }),
  businessListingId: varchar("business_listing_id", { length: 36 }),
  listingId: varchar("listing_id", { length: 36 }),
  /** The YouTube video its YouTube ads play (Google Ads only runs YouTube ads from videos on YouTube). */
  youtubeVideoId: varchar("youtube_video_id", { length: 16 }),
  projectId: varchar("project_id", { length: 36 }),
  name: varchar("name", { length: 160 }).notNull(),
  /** Set only for a listing-less campaign ("From Creative" / "From Video"): the city to target and the ad's destination link. */
  city: varchar("city", { length: 80 }),
  link: text("link"),
  /** Extra localities to target beyond the primary pin/city, and areas to exclude. Each entry: { label, lat, lng, radiusKm }. */
  extraPlaces: jsonb("extra_places").$type<{ label: string; lat: number; lng: number; radiusKm: number }[]>(),
  excludePlaces: jsonb("exclude_places").$type<{ label: string; lat: number; lng: number; radiusKm: number }[]>(),
  /** Ads Manager style settings (src/campaigns/advanced.ts); null = the defaults. */
  advanced: jsonb("advanced").$type<Record<string, unknown>>(),
  goal: varchar("goal", { length: 40 }).notNull().default("Qualified buyers"),
  budgetInr: bigint("budget_inr", { mode: "number" }).notNull(),
  days: smallint("days").notNull().default(15),
  status: campaignStatus("status").notNull().default("draft"),
  plan: jsonb("plan").$type<Record<string, unknown>>(),
  creatives: jsonb("creatives").$type<Record<string, unknown>>(),
  forecast: jsonb("forecast").$type<Record<string, number>>(),
  spendInr: bigint("spend_inr", { mode: "number" }).notNull().default(0),
  leadsCount: integer("leads_count").notNull().default(0),
  qualifiedCount: integer("qualified_count").notNull().default(0),
  launchedAt: timestamp("launched_at", { withTimezone: true }),
  /** Opt-in: shifts next-day budget between Meta and Google toward whichever has the lower cost per qualified lead. */
  autoOptimize: boolean("auto_optimize").notNull().default(false),
  optimizedAt: timestamp("optimized_at", { withTimezone: true }),
  optimizeNote: text("optimize_note"),
  /** Managed ads (run on Topsqill's ad accounts, paid from the wallet). */
  platforms: jsonb("platforms").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  mediaIds: jsonb("media_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  holdPaise: bigint("hold_paise", { mode: "number" }).notNull().default(0),
  chargedPaise: bigint("charged_paise", { mode: "number" }).notNull().default(0),
  feePct: numeric("fee_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewedBy: varchar("reviewed_by", { length: 36 }),
  reviewNote: text("review_note"),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  endReason: varchar("end_reason", { length: 40 }),
  clicksCount: integer("clicks_count").notNull().default(0),
  impressionsCount: bigint("impressions_count", { mode: "number" }).notNull().default(0),
  // Competitive Growth Intelligence, Module 10 (real-estate path): set when this campaign
  // was created from an approved creative concept, for traceability back to the insight.
  sourceConceptBatchId: varchar("source_concept_batch_id", { length: 36 }),
  sourceConceptId: varchar("source_concept_id", { length: 40 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("campaigns_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

export const aiUsage = pgTable("ai_usage", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }),
  feature: varchar("feature", { length: 40 }).notNull(),
  model: varchar("model", { length: 60 }),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  ms: integer("ms"),
  ok: boolean("ok").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ userIdx: index("ai_usage_user_idx").on(t.userId, t.createdAt.desc()) }));

/* --------------------- ad platforms & WhatsApp sending --------------------- */

export const adAccounts = pgTable("ad_accounts", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  platform: varchar("platform", { length: 16 }).notNull(),
  accountId: varchar("account_id", { length: 120 }).notNull(),
  accountName: varchar("account_name", { length: 160 }),
  secretRef: varchar("secret_ref", { length: 160 }),   // Secret Manager name, never the token itself
  status: varchar("status", { length: 16 }).notNull().default("connected"),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  uq: uniqueIndex("ad_accounts_uq").on(t.ownerId, t.platform, t.accountId),
  ownerIdx: index("ad_accounts_owner_idx").on(t.ownerId, t.platform),
}));

export const campaignDeliveries = pgTable("campaign_deliveries", {
  id: varchar("id", { length: 36 }).primaryKey(),
  campaignId: varchar("campaign_id", { length: 36 }).notNull(),
  platform: varchar("platform", { length: 16 }).notNull(),
  externalCampaignId: varchar("external_campaign_id", { length: 120 }),
  status: varchar("status", { length: 16 }).notNull().default("pending"),
  budgetInr: bigint("budget_inr", { mode: "number" }).notNull(),
  error: varchar("error", { length: 300 }),
  stats: jsonb("stats").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
  /** The platform's own ids for everything made (ad set, ad, lead form, budget...). */
  external: jsonb("external").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  /** The Meta ad account and Page this delivery uses; null = Topsqill's own. */
  metaAdAccountId: varchar("meta_ad_account_id", { length: 40 }),
  metaPageId: varchar("meta_page_id", { length: 40 }),
  spendPaise: bigint("spend_paise", { mode: "number" }).notNull().default(0),
  /** The daily budget actually set on the platform right now - distinct from budgetInr (this platform's total share). */
  dailyBudgetPaise: bigint("daily_budget_paise", { mode: "number" }),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  /** When the audience breakdowns were last refreshed (they're fetched less often than totals). */
  breakdownsSyncedAt: timestamp("breakdowns_synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ campaignIdx: index("campaign_deliveries_idx").on(t.campaignId) }));

/**
 * An audience a member built from their own leads (customer list; contacts are hashed before they
 * leave Topsqill) or a lookalike of one. Lives on Topsqill's Meta ad account; only its owner's
 * campaigns may use it.
 */
/** Lead-stage events for Meta's Conversion Leads (one per lead per stage), sent by the worker. */
export const conversionEvents = pgTable("conversion_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  leadId: varchar("lead_id", { length: 36 }).notNull(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  campaignId: varchar("campaign_id", { length: 36 }),
  stage: varchar("stage", { length: 20 }).notNull(),
  eventName: varchar("event_name", { length: 40 }).notNull(),
  metaLeadId: varchar("meta_lead_id", { length: 24 }).notNull(),
  eventTime: timestamp("event_time", { withTimezone: true }).notNull().defaultNow(),
  status: varchar("status", { length: 12 }).notNull().default("pending"),
  attempts: smallint("attempts").notNull().default(0),
  error: varchar("error", { length: 300 }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ leadStageUq: uniqueIndex("conversion_events_lead_stage_uq").on(t.leadId, t.stage) }));

export const adAudiences = pgTable("ad_audiences", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  businessId: varchar("business_id", { length: 36 }),
  name: varchar("name", { length: 120 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),
  source: jsonb("source").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  metaAudienceId: varchar("meta_audience_id", { length: 40 }),
  /** The Meta ad account it lives on; null = Topsqill's own. */
  adAccountId: varchar("ad_account_id", { length: 40 }),
  status: varchar("status", { length: 16 }).notNull().default("processing"),
  people: integer("people").notNull().default(0),
  error: varchar("error", { length: 300 }),
  consentAt: timestamp("consent_at", { withTimezone: true }),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("ad_audiences_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/** One platform's results for one campaign on one day (the platform's own day, in its account timezone). */
export const campaignInsightsDaily = pgTable("campaign_insights_daily", {
  id: varchar("id", { length: 36 }).primaryKey(),
  campaignId: varchar("campaign_id", { length: 36 }).notNull(),
  deliveryId: varchar("delivery_id", { length: 36 }).notNull(),
  platform: varchar("platform", { length: 16 }).notNull(),
  day: date("day").notNull(),
  spendPaise: bigint("spend_paise", { mode: "number" }).notNull().default(0),
  impressions: bigint("impressions", { mode: "number" }).notNull().default(0),
  reach: bigint("reach", { mode: "number" }),
  clicks: bigint("clicks", { mode: "number" }).notNull().default(0),
  leads: integer("leads").notNull().default(0),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  uq: uniqueIndex("campaign_insights_daily_uq").on(t.deliveryId, t.day),
  campaignIdx: index("campaign_insights_daily_campaign_idx").on(t.campaignId, t.day),
}));

/** Lifetime results split by one dimension: age, gender, placement, region (Meta) or device (Google). */
export const campaignInsightBreakdowns = pgTable("campaign_insight_breakdowns", {
  id: varchar("id", { length: 36 }).primaryKey(),
  campaignId: varchar("campaign_id", { length: 36 }).notNull(),
  deliveryId: varchar("delivery_id", { length: 36 }).notNull(),
  platform: varchar("platform", { length: 16 }).notNull(),
  dimension: varchar("dimension", { length: 16 }).notNull(),
  value: varchar("value", { length: 120 }).notNull(),
  spendPaise: bigint("spend_paise", { mode: "number" }).notNull().default(0),
  impressions: bigint("impressions", { mode: "number" }).notNull().default(0),
  clicks: bigint("clicks", { mode: "number" }).notNull().default(0),
  leads: integer("leads").notNull().default(0),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  uq: uniqueIndex("campaign_insight_breakdowns_uq").on(t.deliveryId, t.dimension, t.value),
  campaignIdx: index("campaign_insight_breakdowns_campaign_idx").on(t.campaignId, t.dimension),
}));

/**
 * Phase 5: an AI-found alert or suggestion about a campaign's real performance -
 * never applied on its own (Phase 4's opt-in budget shifting is the one
 * exception), always shown with why it matters and what's recommended, and
 * resolved only by the owner approving, rejecting or dismissing it.
 */
export const campaignRecommendations = pgTable("campaign_recommendations", {
  id: varchar("id", { length: 36 }).primaryKey(),
  campaignId: varchar("campaign_id", { length: 36 }).notNull(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),             // 'alert' | 'suggestion'
  category: varchar("category", { length: 40 }).notNull(),
  title: varchar("title", { length: 160 }).notNull(),
  why: text("why").notNull(),                                  // Section 15 step 1: observation
  evidence: text("evidence"),                                  // Section 15 step 2
  diagnosis: text("diagnosis"),                                // Section 15 step 3
  impact: text("impact").notNull(),                            // Section 15 step 5: expected impact
  confidence: varchar("confidence", { length: 10 }).notNull(), // 'low' | 'medium' | 'high' - step 6
  action: text("action"),                                      // Section 15 step 4: recommendation
  risk: text("risk"),                                          // Section 15 step 7
  approval: text("approval"),                                  // Section 15 step 8
  priority: integer("priority").notNull().default(0),          // deterministic ranking score, highest first
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  status: varchar("status", { length: 16 }).notNull().default("pending"), // + 'stale' once the situation no longer supports it
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (t) => ({
  campaignIdx: index("campaign_recommendations_campaign_idx").on(t.campaignId, t.createdAt.desc()),
  ownerIdx: index("campaign_recommendations_owner_idx").on(t.ownerId, t.status, t.priority.desc()),
}));

/** A member's own Instagram (business or creator) account, for picking their posts and reels. */
export const instagramAccounts = pgTable("instagram_accounts", {
  ownerId: varchar("owner_id", { length: 36 }).primaryKey(),
  igUserId: varchar("ig_user_id", { length: 40 }).notNull(),
  username: varchar("username", { length: 60 }),
  secretRef: text("secret_ref").notNull(),                         // the token, in Secret Manager
  canPost: boolean("can_post").notNull().default(false),           // they allowed Topsqill to publish
  pages: jsonb("pages").$type<{ id: string; name: string }[]>().notNull().default(sql`'[]'::jsonb`),   // every Page they manage
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A member's own Facebook Page, for picking its photos and videos. */
export const facebookAccounts = pgTable("facebook_accounts", {
  ownerId: varchar("owner_id", { length: 36 }).primaryKey(),
  pageId: varchar("page_id", { length: 40 }).notNull(),
  pageName: varchar("page_name", { length: 120 }),
  secretRef: text("secret_ref").notNull(),                         // the Page token, in Secret Manager
  canPost: boolean("can_post").notNull().default(false),           // they allowed Topsqill to publish
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One Meta ad account per advertiser (business id, or the owner's id without one); no advertiser = a spare. */
export const metaAdAccounts = pgTable("meta_ad_accounts", {
  id: varchar("id", { length: 36 }).primaryKey(),
  adAccountId: varchar("ad_account_id", { length: 40 }).unique(),
  advertiserId: varchar("advertiser_id", { length: 36 }).unique(),
  ownerId: varchar("owner_id", { length: 36 }),
  name: varchar("name", { length: 120 }).notNull().default(""),
  status: varchar("status", { length: 16 }).notNull().default("creating"),       // creating | ready | needs_account
  error: varchar("error", { length: 300 }),
  billing: varchar("billing", { length: 12 }).notNull().default("unknown"),      // unknown | none | empty | ok
  billingCheckedAt: timestamp("billing_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One Google Ads account per advertiser, under Topsqill's manager account (no advertiser = spare). */
export const googleAdAccounts = pgTable("google_ad_accounts", {
  id: varchar("id", { length: 36 }).primaryKey(),
  customerId: varchar("customer_id", { length: 20 }).unique(),
  advertiserId: varchar("advertiser_id", { length: 36 }).unique(),
  ownerId: varchar("owner_id", { length: 36 }),
  name: varchar("name", { length: 120 }).notNull().default(""),
  status: varchar("status", { length: 16 }).notNull().default("creating"),       // creating | ready | needs_account
  error: varchar("error", { length: 300 }),
  billing: varchar("billing", { length: 12 }).notNull().default("unknown"),      // unknown | none | ok
  billingCheckedAt: timestamp("billing_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The advertiser's own Facebook Page its Meta ads run under. */
export const metaAdPages = pgTable("meta_ad_pages", {
  advertiserId: varchar("advertiser_id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  pageId: varchar("page_id", { length: 40 }).notNull(),
  pageName: varchar("page_name", { length: 120 }),
  status: varchar("status", { length: 16 }).notNull().default("requested"),      // requested | terms | ready | declined | problem
  error: varchar("error", { length: 300 }),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ pageIdx: index("meta_ad_pages_page_idx").on(t.pageId) }));

/** A member's own YouTube channel, for posting their videos to it. */
export const youtubeAccounts = pgTable("youtube_accounts", {
  ownerId: varchar("owner_id", { length: 36 }).primaryKey(),
  channelId: varchar("channel_id", { length: 40 }).notNull(),
  channelName: varchar("channel_name", { length: 120 }),
  secretRef: text("secret_ref").notNull(),
  canPost: boolean("can_post").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const whatsappAccounts = pgTable("whatsapp_accounts", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  wabaId: varchar("waba_id", { length: 60 }).notNull(),
  phoneNumberId: varchar("phone_number_id", { length: 60 }).notNull(),
  displayNumber: varchar("display_number", { length: 20 }),
  secretRef: varchar("secret_ref", { length: 160 }),
  qualityRating: varchar("quality_rating", { length: 16 }),
  status: varchar("status", { length: 16 }).notNull().default("connected"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  uq: uniqueIndex("whatsapp_accounts_uq").on(t.phoneNumberId),
  ownerIdx: index("whatsapp_accounts_owner_idx").on(t.ownerId),
}));

export const whatsappMessages = pgTable("whatsapp_messages", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  leadId: varchar("lead_id", { length: 36 }),
  toNumber: varchar("to_number", { length: 16 }).notNull(),
  direction: varchar("direction", { length: 8 }).notNull(),
  template: varchar("template", { length: 80 }),
  body: text("body"),
  wamid: varchar("wamid", { length: 120 }),
  status: varchar("status", { length: 16 }).notNull().default("queued"),
  error: varchar("error", { length: 300 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  leadIdx: index("whatsapp_messages_lead_idx").on(t.leadId, t.createdAt.desc()),
  ownerIdx: index("whatsapp_messages_owner_idx").on(t.ownerId, t.createdAt.desc()),
}));

/** Topsqill's own WhatsApp number: what people wrote to it, and the team's replies. Kept for 180 days. */
export const whatsappInbox = pgTable("whatsapp_inbox", {
  id: varchar("id", { length: 36 }).primaryKey(),
  phone: varchar("phone", { length: 20 }).notNull(),
  name: varchar("name", { length: 120 }),
  direction: varchar("direction", { length: 3 }).notNull(),   // 'in' | 'out'
  kind: varchar("kind", { length: 16 }).notNull().default("text"),
  body: text("body"),
  mediaId: varchar("media_id", { length: 80 }),
  wamid: varchar("wamid", { length: 200 }),
  error: varchar("error", { length: 300 }),
  sentBy: varchar("sent_by", { length: 36 }),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wamidUq: uniqueIndex("whatsapp_inbox_wamid_uq").on(t.wamid),
  phoneIdx: index("whatsapp_inbox_phone_idx").on(t.phone, t.createdAt.desc()),
}));

export const whatsappOptins = pgTable("whatsapp_optins", {
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  phone: varchar("phone", { length: 16 }).notNull(),
  source: varchar("source", { length: 40 }).notNull(),
  proof: varchar("proof", { length: 200 }),
  optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.ownerId, t.phone] }) }));

/* ---------------------------------- audit ---------------------------------- */

/** Platform settings an admin can change without a deploy, e.g. "ai": { enabled, disabled[], model }. */
/** Each member's prepaid ad wallet, in paise. */
export const wallets = pgTable("wallets", {
  ownerId: varchar("owner_id", { length: 36 }).primaryKey(),
  balancePaise: bigint("balance_paise", { mode: "number" }).notNull().default(0),
  heldPaise: bigint("held_paise", { mode: "number" }).notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const walletTxns = pgTable("wallet_txns", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),
  amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
  balanceAfter: bigint("balance_after", { mode: "number" }).notNull(),
  heldAfter: bigint("held_after", { mode: "number" }).notNull(),
  campaignId: varchar("campaign_id", { length: 36 }),
  paymentId: varchar("payment_id", { length: 36 }),
  ref: varchar("ref", { length: 120 }).notNull(),
  note: varchar("note", { length: 300 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const payments = pgTable("payments", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  provider: varchar("provider", { length: 16 }).notNull().default("razorpay"),
  orderId: varchar("order_id", { length: 64 }).notNull(),
  paymentId: varchar("payment_id", { length: 64 }),
  amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
  gstPaise: bigint("gst_paise", { mode: "number" }).notNull().default(0),
  totalPaise: bigint("total_paise", { mode: "number" }).notNull(),
  status: varchar("status", { length: 16 }).notNull().default("created"),
  invoiceNo: varchar("invoice_no", { length: 40 }),
  billing: jsonb("billing").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
});

export const appSettings = pgTable("app_settings", {
  key: varchar("key", { length: 40 }).primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedBy: varchar("updated_by", { length: 36 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: varchar("id", { length: 36 }).primaryKey(),
  actorId: varchar("actor_id", { length: 36 }),
  action: varchar("action", { length: 60 }).notNull(),
  targetType: varchar("target_type", { length: 40 }),
  targetId: varchar("target_id", { length: 36 }),
  meta: jsonb("meta").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ recentIdx: index("audit_recent_idx").on(t.createdAt.desc()) }));

/**
 * Universal Multi-Industry Support: a non-real-estate business's own profile
 * (Section 3, AI Business Discovery Engine). Entirely separate from the
 * dealer/builder real-estate flow in listings/campaigns - a member can own
 * both a real-estate presence and one or more of these business profiles.
 */
export const businesses = pgTable("businesses", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  industryId: varchar("industry_id", { length: 60 }).notNull(),
  businessModel: varchar("business_model", { length: 120 }),
  // Photos, videos and a brochure/PDF on this business's own public page - same media pipeline every
  // listing uses, same Gallery/PlansAndDocs components real-estate listings already render with.
  mediaIds: jsonb("media_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  description: text("description"),
  products: text("products"),
  targetSegments: text("target_segments"),
  geographicMarkets: text("geographic_markets"),
  // Where the business itself is - distinct from geographicMarkets (where it sells/serves).
  city: varchar("city", { length: 120 }),
  address: varchar("address", { length: 300 }),
  // Every place it operates from; the first is the main one and fills city and address above.
  locations: jsonb("locations").$type<{ label?: string; address?: string; city?: string; lat?: number | null; lng?: number | null }[]>().notNull().default(sql`'[]'::jsonb`),
  pricingNotes: text("pricing_notes"),
  revenueModel: varchar("revenue_model", { length: 120 }),
  acquisitionGoals: text("acquisition_goals"),
  salesCycle: varchar("sales_cycle", { length: 60 }),
  marketingBudgetInr: bigint("marketing_budget_inr", { mode: "number" }),
  existingChannels: jsonb("existing_channels").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  // Trust signals shown on the public page - displayed as-is, never independently verified.
  website: varchar("website", { length: 300 }),
  registrationNo: varchar("registration_no", { length: 80 }),
  foundedYear: integer("founded_year"),
  socialLinks: jsonb("social_links").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  // Autonomous Growth Strategist (Module 13): off by default - a member opts in per business.
  autonomousGrowthEnabled: boolean("autonomous_growth_enabled").notNull().default(false),
  autonomousGrowthIntervalDays: integer("autonomous_growth_interval_days").notNull().default(7),
  autonomousGrowthLastRunAt: timestamp("autonomous_growth_last_run_at", { withTimezone: true }),
  // 'research_only' (market gaps only) or 'recommendations' (gaps + strategy + audience, the original
  // default). The spec's other two modes - "prepare actions for approval" and "autonomous execution
  // within approved limits" - would mean generating a concept or launching a campaign without a human
  // having approved the opportunity/strategy it's built on first, which breaks the approve-before-act
  // discipline this whole feature (and Phase 4) is built on, so they aren't offered.
  autonomousGrowthMode: varchar("autonomous_growth_mode", { length: 20 }).notNull().default("recommendations"),
  // Brochure and landing page (see business/brochure.ts): AI-written, editable, public once published.
  brochure: jsonb("brochure").$type<import("../business/brochure").Brochure | null>(),
  // 'active' | 'paused' - a paused business is hidden from public browsing, its owner still sees it.
  status: varchar("status", { length: 12 }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("businesses_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/**
 * A structured listing for whatever a non-real-estate business actually
 * sells - a specific product, course, service or vehicle - the generic-
 * business equivalent of a real-estate `listings` row. `fieldGroup` is
 * derived once, at creation, from the business's industry (see
 * listing-fields.ts); `fields` holds that group's own structured data, never
 * free text standing in for it. Real estate's own `listings` table is
 * untouched by this - this is only for the generic Business flow.
 */
export const businessListings = pgTable("business_listings", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("business_id", { length: 36 }).notNull(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  fieldGroup: varchar("field_group", { length: 20 }).notNull(),
  fields: jsonb("fields").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  description: text("description"),
  status: varchar("status", { length: 12 }).notNull().default("active"),  // 'active' | 'paused' | 'draft'
  // Uploaded photos/videos; the first is the cover - same media pipeline real estate listings use.
  mediaIds: jsonb("media_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  viewCount: integer("view_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ businessIdx: index("business_listings_business_idx").on(t.businessId, t.createdAt.desc()) }));

/**
 * A buyer's posted need for anything other than real estate - the generic-
 * business analogue of `requirements`. `sector` picks the same field group a
 * business listing in that sector would use (see listing-fields.ts); unlike
 * a business listing, `sector` is stored directly (a buyer doesn't belong to
 * one business/industry) rather than derived from an industryId.
 */
export const businessRequirements = pgTable("business_requirements", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  sector: varchar("sector", { length: 30 }).notNull(),
  fieldGroup: varchar("field_group", { length: 20 }).notNull(),
  fields: jsonb("fields").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  city: varchar("city", { length: 120 }),
  // The kind of business needed and where; who was told. Private ones are seen only by the poster and those told.
  industryId: varchar("industry_id", { length: 60 }),
  speciality: varchar("speciality", { length: 80 }),
  area: varchar("area", { length: 160 }),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  private: boolean("private").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull().default(sql`now() + interval '60 days'`),
  notifiedUserIds: jsonb("notified_user_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  minBudgetInr: bigint("min_budget_inr", { mode: "number" }),
  maxBudgetInr: bigint("max_budget_inr", { mode: "number" }),
  timeline: varchar("timeline", { length: 32 }),
  note: text("note"),
  status: varchar("status", { length: 12 }).notNull().default("active"), // 'active' | 'closed'
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  sectorIdx: index("business_requirements_sector_idx").on(t.sector, t.createdAt.desc()).where(sql`${t.status} = 'active'`),
  userIdx: index("business_requirements_user_idx").on(t.userId, t.createdAt.desc()),
}));

/**
 * A draft marketing plan for a non-real-estate business (Universal Campaign
 * Objectives/Conversion Engine, Sections 5-6). Deliberately not wired to
 * Meta/Google launch yet - see MarketingAssistantService's sibling
 * GenericCampaignsService for why. Kept separate from `campaigns` (the
 * real-estate ad-launch table) so neither flow can affect the other.
 */
export const genericCampaigns = pgTable("generic_campaigns", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("business_id", { length: 36 }).notNull(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  // Which specific product/course/service this plan is for, when the business has one set up.
  businessListingId: varchar("business_listing_id", { length: 36 }),
  name: varchar("name", { length: 160 }).notNull(),
  objective: varchar("objective", { length: 60 }).notNull(),
  conversionEvent: varchar("conversion_event", { length: 80 }).notNull(),
  budgetInr: bigint("budget_inr", { mode: "number" }).notNull(),
  days: smallint("days").notNull().default(15),
  notes: text("notes"),
  status: varchar("status", { length: 16 }).notNull().default("draft"),  // 'draft', or 'launched' once run as a real campaign
  /** The real campaign this plan was run as (Run as a campaign). */
  campaignId: varchar("campaign_id", { length: 36 }),
  // Competitive Growth Intelligence, Module 10: when this draft was created from an
  // approved creative concept, a snapshot of it (so it's still here even if the
  // concept batch is later changed) plus where it came from, for traceability.
  creative: jsonb("creative").$type<Record<string, unknown>>(),
  sourceConceptBatchId: varchar("source_concept_batch_id", { length: 36 }),
  sourceConceptId: varchar("source_concept_id", { length: 40 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ businessIdx: index("generic_campaigns_business_idx").on(t.businessId, t.createdAt.desc()) }));

/**
 * Universal Customer Differentiator Engine, Workstream 2: a saved CRM
 * segment (AND/OR/NOT conditions over real lead fields - see
 * src/customer-intelligence/differentiators.ts). `definition` is a
 * SegmentDefinition; evaluated against real leads at read time, not
 * cached, so it's never stale. Never pushed to any ad platform - no
 * Custom Audience integration exists yet.
 */
/**
 * AI Campaign Evolution (first-party slice): a set of proposed redesign
 * versions for one existing campaign, each a list of concrete changes
 * (reason/evidence/expected impact/confidence/risk per change, the same
 * discipline as Phase 5's recommendation framework). Never applied to the
 * live campaign directly - approved changes become a new draft campaign
 * instead, via the normal review/launch flow.
 */
export const campaignEvolutions = pgTable("campaign_evolutions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  campaignId: varchar("campaign_id", { length: 36 }).notNull(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  source: varchar("source", { length: 16 }).notNull().default("rules"),  // 'claude' | 'rules'
  versions: jsonb("versions").$type<Record<string, unknown>[]>().notNull(),
  decisions: jsonb("decisions").$type<Record<string, "approved" | "rejected">>().notNull().default(sql`'{}'::jsonb`),
  status: varchar("status", { length: 16 }).notNull().default("proposed"),  // 'proposed' | 'applied'
  appliedCampaignId: varchar("applied_campaign_id", { length: 36 }),
  appliedVersionId: varchar("applied_version_id", { length: 36 }),  // which of `versions` was applied - the real hypothesis for Section 13's experiment report
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ campaignIdx: index("campaign_evolutions_campaign_idx").on(t.campaignId, t.createdAt.desc()) }));

export const customerSegments = pgTable("customer_segments", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
  source: varchar("source", { length: 16 }).notNull().default("manual"),  // 'manual' | 'ai'
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("customer_segments_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/**
 * Continuous Market Learning (Campaign Evolution spec, Section 11): a saved
 * Meta Ad Library search the worker re-runs on a schedule, so new ads from
 * the same search surface on their own instead of needing a manual re-check.
 * Respects Meta's rate limits - see worker/competitor-monitor.ts for the
 * actual interval and batch size.
 */
export const competitorWatches = pgTable("competitor_watches", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  searchTerms: varchar("search_terms", { length: 200 }).notNull(),
  competitorId: varchar("competitor_id", { length: 36 }),  // optional link to a saved `competitors` row
  // How often (in hours) the worker re-checks this one watch - configurable per watch (Module 12 extension), default matches the old fixed 6-hour pace.
  checkIntervalHours: integer("check_interval_hours").notNull().default(6),
  manual: boolean("manual").notNull().default(false),   // rival ads logged by hand; never re-searched
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("competitor_watches_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/** One real ad already seen for a watch, so the next check can tell what's genuinely new. */
export const competitorWatchAds = pgTable("competitor_watch_ads", {
  id: varchar("id", { length: 36 }).primaryKey(),
  watchId: varchar("watch_id", { length: 36 }).notNull(),
  fingerprint: varchar("fingerprint", { length: 64 }).notNull(),   // hash of page name + headline + body (Ad Library gives no stable ad id)
  pageName: varchar("page_name", { length: 160 }),
  headline: varchar("headline", { length: 200 }),
  body: varchar("body", { length: 600 }),
  offer: varchar("offer", { length: 200 }),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  uq: uniqueIndex("competitor_watch_ads_uq").on(t.watchId, t.fingerprint),
  watchIdx: index("competitor_watch_ads_watch_idx").on(t.watchId),
}));

/**
 * Competitor Discovery (Competitive Growth Intelligence spec, Module 1): a
 * named competitor the member is tracking, entered by hand or suggested by
 * AI from their business profile. An AI suggestion is never auto-accepted -
 * `status` starts "suggested" and only becomes "accepted" when the member
 * says so, and `rationale` always records why the AI proposed it so that
 * can be checked rather than taken on faith.
 */
export const competitors = pgTable("competitors", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  /** Which of the member's businesses this rival competes with. Null shows under all of them. */
  businessId: varchar("business_id", { length: 36 }),
  name: varchar("name", { length: 160 }).notNull(),
  website: varchar("website", { length: 300 }),
  category: varchar("category", { length: 20 }).notNull().default("direct"),
  // 'direct' | 'indirect' | 'substitute' | 'emerging' | 'premium' | 'price_focused' | 'market_leader' | 'regional'
  status: varchar("status", { length: 10 }).notNull().default("accepted"),  // 'suggested' | 'accepted' | 'rejected'
  source: varchar("source", { length: 10 }).notNull().default("manual"),   // 'manual' | 'ai'
  rationale: text("rationale"),     // why an AI suggestion was proposed - required evidence, never a bare name
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  ownerIdx: index("competitors_owner_idx").on(t.ownerId, t.createdAt.desc()),
  ownerStatusIdx: index("competitors_owner_status_idx").on(t.ownerId, t.status),
}));

/**
 * Competitor Creative Analyser (Module 3): a persisted, structured AI
 * breakdown of a batch of real ads just fetched from the Ad Library -
 * visual/copy/commercial strategy plus a classification, each kept
 * separate from raw fact so inferred strategy is never confused with what
 * the source actually returned. `source` is 'claude' only when the model
 * really ran; a 'rules' fallback never happens here (if AI is off, no row
 * is written - see CompetitorCreativeAnalysisService).
 */
export const competitorCreativeAnalyses = pgTable("competitor_creative_analyses", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  competitorId: varchar("competitor_id", { length: 36 }),
  searchTerms: varchar("search_terms", { length: 200 }).notNull(),
  adCount: integer("ad_count").notNull(),
  visualStrategy: text("visual_strategy").notNull(),
  copyStrategy: text("copy_strategy").notNull(),
  commercialStrategy: text("commercial_strategy").notNull(),
  classification: jsonb("classification").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  confidence: varchar("confidence", { length: 10 }).notNull(),  // 'low' | 'medium' | 'high'
  source: varchar("source", { length: 10 }).notNull().default("claude"),
  // Where the ad text analysed came from - 'meta_api' (a real Ad Library search,
  // UK/EU only) or 'manual' (typed in by hand - the only option for markets like
  // India that ads_archive simply doesn't serve). Never conflated: the UI and
  // this column both say which one produced a given analysis.
  inputSource: varchar("input_source", { length: 10 }).notNull().default("meta_api"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  ownerIdx: index("competitor_creative_analyses_owner_idx").on(t.ownerId, t.createdAt.desc()),
  competitorIdx: index("competitor_creative_analyses_competitor_idx").on(t.competitorId, t.createdAt.desc()),
}));

/**
 * Landing Page Intelligence (Module 4): a persisted, structured AI
 * breakdown of a competitor's real landing page - messaging, offers, CTAs
 * and trust signals, each kept separate from raw fact (the page text
 * itself isn't stored here, only the structured read). `source` is
 * 'claude' only when the model really ran; AI-off refuses rather than
 * fabricating. `inputSource` is 'fetched' when our own server (or a paid
 * unlocker) read the page live, or 'manual' when the member pasted the
 * text by hand - for pages that block automated readers.
 */
export const competitorLandingPageAnalyses = pgTable("competitor_landing_page_analyses", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  competitorId: varchar("competitor_id", { length: 36 }),
  url: varchar("url", { length: 500 }),
  pageTitle: varchar("page_title", { length: 300 }),
  headline: text("headline").notNull(),
  subheadline: text("subheadline"),
  keyMessages: jsonb("key_messages").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  offers: jsonb("offers").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  ctas: jsonb("ctas").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  trustSignals: jsonb("trust_signals").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  pricingMentioned: text("pricing_mentioned"),
  formFields: jsonb("form_fields").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  confidence: varchar("confidence", { length: 10 }).notNull(),  // 'low' | 'medium' | 'high'
  source: varchar("source", { length: 10 }).notNull().default("claude"),
  inputSource: varchar("input_source", { length: 10 }).notNull().default("fetched"),  // 'fetched' | 'manual'
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  ownerIdx: index("competitor_landing_page_analyses_owner_idx").on(t.ownerId, t.createdAt.desc()),
  competitorIdx: index("competitor_landing_page_analyses_competitor_idx").on(t.competitorId, t.createdAt.desc()),
}));

/**
 * Competitive Market Gap Engine (Module 5): one generated batch of
 * opportunities comparing the member's own business profile against their
 * tracked (accepted) competitors and any creative analyses already saved
 * for them. Each opportunity in `opportunities` carries its own evidence,
 * confidence, risk and validation experiment - never a bare claim. Never
 * says a segment is "underserved" from a mere absence of observed ads (the
 * spec's explicit ban) - that discipline lives in the prompt, not here.
 * `decisions` mirrors campaignEvolutions: the member approves/rejects each
 * opportunity by id before anything downstream (the Strategy Generator)
 * treats it as accepted.
 */
export const marketGapAnalyses = pgTable("market_gap_analyses", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  businessId: varchar("business_id", { length: 36 }),
  // Alternative grounding to a real estate listing instead of a generic business profile.
  listingId: varchar("listing_id", { length: 36 }),
  // Alternative grounding to one specific product/course/service of a business, instead of its whole profile.
  businessListingId: varchar("business_listing_id", { length: 36 }),
  competitorIds: jsonb("competitor_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  opportunities: jsonb("opportunities").$type<Record<string, unknown>[]>().notNull(),
  decisions: jsonb("decisions").$type<Record<string, "approved" | "rejected">>().notNull().default(sql`'{}'::jsonb`),
  source: varchar("source", { length: 10 }).notNull().default("claude"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("market_gap_analyses_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/**
 * Competitive Strategy Generator (Module 6): 1-3 differentiation strategies
 * picked from a fixed template list (never invented) and grounded in the
 * business profile, tracked competitors, and optionally one market-gap
 * analysis's approved opportunities. Same approve/reject-by-id discipline
 * as the gap engine; nothing here launches a campaign on its own.
 */
export const competitiveStrategies = pgTable("competitive_strategies", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  businessId: varchar("business_id", { length: 36 }),
  listingId: varchar("listing_id", { length: 36 }),
  businessListingId: varchar("business_listing_id", { length: 36 }),
  competitorIds: jsonb("competitor_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  marketGapAnalysisId: varchar("market_gap_analysis_id", { length: 36 }),
  strategies: jsonb("strategies").$type<Record<string, unknown>[]>().notNull(),
  decisions: jsonb("decisions").$type<Record<string, "approved" | "rejected">>().notNull().default(sql`'{}'::jsonb`),
  source: varchar("source", { length: 10 }).notNull().default("claude"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("competitive_strategies_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/**
 * Creative Opportunity Generator (Module 7): a batch of original campaign
 * concepts (angle, headlines, primary texts, CTA variations, visual/video/
 * carousel ideas) grounded in exactly one APPROVED market-gap opportunity
 * or competitive-strategy item - never a reproduction of a competitor's
 * real ad text. Same approve/reject-by-id discipline as the two tables
 * above; "add to campaign" wiring is a later phase, not this one.
 */
export const creativeConcepts = pgTable("creative_concepts", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  marketGapAnalysisId: varchar("market_gap_analysis_id", { length: 36 }),
  opportunityId: varchar("opportunity_id", { length: 40 }),
  competitiveStrategyId: varchar("competitive_strategy_id", { length: 36 }),
  strategyItemId: varchar("strategy_item_id", { length: 40 }),
  label: varchar("label", { length: 200 }).notNull(),
  concepts: jsonb("concepts").$type<Record<string, unknown>[]>().notNull(),
  decisions: jsonb("decisions").$type<Record<string, "approved" | "rejected">>().notNull().default(sql`'{}'::jsonb`),
  source: varchar("source", { length: 10 }).notNull().default("claude"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("creative_concepts_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/**
 * Competitive Audience Strategy (Module 9): a batch of audience segment
 * hypotheses grounded in a business profile, any saved first-party CRM
 * segments, and optionally tracked competitors as context - never a
 * competitor's actual customer list or private audience data (the spec's
 * explicit ban), and never a fabricated numeric audience size. Same
 * approve/reject-by-id discipline as the rest of this module.
 */
export const audienceStrategies = pgTable("audience_strategies", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  businessId: varchar("business_id", { length: 36 }).notNull(),
  competitorIds: jsonb("competitor_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  segments: jsonb("segments").$type<Record<string, unknown>[]>().notNull(),
  decisions: jsonb("decisions").$type<Record<string, "approved" | "rejected">>().notNull().default(sql`'{}'::jsonb`),
  source: varchar("source", { length: 10 }).notNull().default("claude"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("audience_strategies_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

/**
 * Autonomous Growth Strategist (Module 13): an audit trail of each
 * scheduled run - what it produced (or why it produced nothing). Every
 * item it creates still lands in the member's normal approve/reject queue
 * (market_gap_analyses, competitive_strategies, audience_strategies) -
 * nothing here is ever auto-applied; this table only records what ran.
 */
/**
 * Competitive Creative Intelligence (Module 8): one generated batch of
 * findings comparing the member's own real campaign creative and recorded
 * performance against competitor creative patterns already analysed
 * (Module 3/4). `campaignIds` names the member's own campaigns actually
 * used as evidence - a real, auditable link back to real data, never a
 * recomputation of metrics that live on the campaigns table itself.
 */
export const creativeIntelligenceAnalyses = pgTable("creative_intelligence_analyses", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  campaignIds: jsonb("campaign_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  competitorIds: jsonb("competitor_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  findings: jsonb("findings").$type<Record<string, unknown>[]>().notNull(),
  decisions: jsonb("decisions").$type<Record<string, "approved" | "rejected">>().notNull().default(sql`'{}'::jsonb`),
  source: varchar("source", { length: 10 }).notNull().default("claude"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ ownerIdx: index("creative_intelligence_analyses_owner_idx").on(t.ownerId, t.createdAt.desc()) }));

export const autonomousGrowthRuns = pgTable("autonomous_growth_runs", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: varchar("owner_id", { length: 36 }).notNull(),
  businessId: varchar("business_id", { length: 36 }).notNull(),
  status: varchar("status", { length: 12 }).notNull(),  // 'completed' | 'skipped' | 'failed'
  reason: text("reason"),                                 // why skipped/failed, or a short summary when completed
  marketGapAnalysisId: varchar("market_gap_analysis_id", { length: 36 }),
  competitiveStrategyId: varchar("competitive_strategy_id", { length: 36 }),
  audienceStrategyId: varchar("audience_strategy_id", { length: 36 }),
  opportunityCount: integer("opportunity_count").notNull().default(0),
  strategyCount: integer("strategy_count").notNull().default(0),
  segmentCount: integer("segment_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  ownerIdx: index("autonomous_growth_runs_owner_idx").on(t.ownerId, t.createdAt.desc()),
  businessIdx: index("autonomous_growth_runs_business_idx").on(t.businessId, t.createdAt.desc()),
}));

/** Members' account access keys (encrypted), used when Google Secret Manager isn't set up. */
export const appSecrets = pgTable("app_secrets", {
  name: text("name").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
