import { Body, Controller, ForbiddenException, Get, Header, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards, type RawBodyRequest } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import { IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min, ArrayMaxSize, ValidateNested } from "class-validator";
import { AdsService } from "./ads.service";
import { CurrentUser, AuthUser, Public } from "../auth/public.decorator";
import { AdminGuard } from "../auth/jwt.guard";
import { verifyMetaSignature } from "../common/meta-signature";
import { env, isProd } from "../common/env";

class BillingDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(15) gstin?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(2) stateCode?: string;
}
class TopupDto {
  @IsInt() @Min(100) @Max(1_000_000) amountInr: number;
  @IsOptional() @ValidateNested() @Type(() => BillingDto) billing?: BillingDto;
}
class ConfirmDto {
  @IsString() @MaxLength(64) orderId: string;
  @IsString() @MaxLength(64) paymentId: string;
  @IsString() @MaxLength(200) signature: string;
}
class AdEnquiryDto {
  @IsString() @MaxLength(80) name: string;
  @IsString() @MaxLength(20) phone: string;
  @IsOptional() @IsString() @MaxLength(500) message?: string;
  @IsOptional() @IsString() @MaxLength(160) email?: string;
  @IsOptional() @IsObject() answers?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(12) adSource?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}
class AdvancedDto { @IsObject() advanced: Record<string, unknown>; }
class LinkedInAudienceDto { @IsObject() audience: Record<string, unknown>; }
class SubmitDto {
  @IsArray() @ArrayMaxSize(4) @IsIn(["meta", "google", "youtube", "linkedin"], { each: true }) platforms: string[];
  /** The video's YouTube link, for YouTube ads (a listing's own YouTube video is used when this is left out). */
  @IsOptional() @IsString() @MaxLength(300) youtubeUrl?: string;
  /** The member's own video chosen for YouTube; it wins over any link. */
  @IsOptional() @IsString() @MaxLength(64) youtubeMediaId?: string;
  @IsInt() @Min(500) @Max(10_000_000) budgetInr: number;
  @IsInt() @Min(3) @Max(90) days: number;
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) mediaIds: string[];
}
class DecideDto {
  @IsIn(["approve", "reject"]) decision: "approve" | "reject";
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class AdjustDto {
  @IsNumber() @Min(-1_000_000) @Max(1_000_000) amountInr: number;
  @IsString() @MaxLength(300) note: string;
}
class AutoOptimizeDto {
  @IsBoolean() on: boolean;
}
class AddToLiveDto {
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) addInr?: number;
  @IsOptional() @IsInt() @Min(0) @Max(90) addDays?: number;
}
class VersionDto { @IsBoolean() on: boolean; }

/** The member's ad wallet: balance, history, adding money, invoices. */
@ApiTags("wallet")
@Controller("v1/wallet")
export class WalletController {
  constructor(private readonly ads: AdsService) {}

  @Get("minimums") @ApiOperation({ summary: "Smallest top-up and campaign budget right now" })
  minimums() { return this.ads.minimums(); }

  @Get() @ApiOperation({ summary: "My ad wallet: balance, money set aside, history, invoices" })
  get(@CurrentUser() u: AuthUser) { return this.ads.wallet(u.id); }

  @Post("topup") @ApiOperation({ summary: "Start adding money (creates a Razorpay order)" })
  topup(@CurrentUser() u: AuthUser, @Body() dto: TopupDto) { return this.ads.startTopup(u.id, dto.amountInr, (dto.billing ?? {}) as Record<string, string>); }

  @Post("topup/confirm") @ApiOperation({ summary: "Finish adding money once the checkout succeeds" })
  confirm(@CurrentUser() u: AuthUser, @Body() dto: ConfirmDto) { return this.ads.confirmTopup(u.id, dto.orderId, dto.paymentId, dto.signature); }

  @Get("invoices/:id")
  invoice(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.invoice(u.id, id, u.isAdmin); }
}

/** Running a campaign's ads: costs, submitting for review, and controls. */
@ApiTags("campaigns")
@Controller("v1/campaigns")
export class CampaignAdsController {
  constructor(private readonly ads: AdsService) {}

  @Get("targeting/languages") @ApiOperation({ summary: "Facebook languages matching a word, for language targeting" })
  languages(@Query("q") q: string) { return this.ads.languages(q); }

  @Get("targeting/interests") @ApiOperation({ summary: "Facebook/Instagram targeting interests matching a word" })
  interests(@Query("q") q: string) { return this.ads.interests(q); }

  @Get(":id/linkedin-audience") @ApiOperation({ summary: "Who sees the campaign on LinkedIn (job functions, seniority, company size): saved or AI-picked, with its size" })
  linkedinAudience(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.linkedinAudience(u.id, id); }

  @Post(":id/linkedin-audience") @ApiOperation({ summary: "Save who sees the campaign on LinkedIn (before review only)" })
  setLinkedInAudience(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: LinkedInAudienceDto) { return this.ads.setLinkedInAudience(u.id, id, dto.audience); }

  @Patch(":id/advanced") @ApiOperation({ summary: "Ads Manager style settings: objective, audience, placements, bidding (before review only)" })
  advanced(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: AdvancedDto) { return this.ads.setAdvanced(u.id, id, dto.advanced); }

  @Get(":id/ads") @ApiOperation({ summary: "Where the ads can run, what it costs, the wallet, and live results" })
  info(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.adsInfo(u.id, id); }

  @Post(":id/meta-restore") @ApiOperation({ summary: "Put the approved budget and end date back on Meta now" })
  metaRestore(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.metaRestore(u.id, id); }

  @Get(":id/meta-check") @ApiOperation({ summary: "Each chosen setting beside what Meta actually has for the running ads" })
  metaCheck(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.metaCheck(u.id, id); }

  @Post(":id/submit") @ApiOperation({ summary: "Send the campaign for review (sets the budget aside)" })
  submit(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: SubmitDto) { return this.ads.submit(u.id, id, dto); }

  @Post(":id/withdraw")
  withdraw(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.withdraw(u.id, id); }

  @Post(":id/pause")
  pause(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.pause(u.id, id); }

  @Post(":id/resume")
  resume(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.resume(u.id, id); }

  @Post(":id/end")
  end(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.end(u.id, id); }

  @Post(":id/refresh") @ApiOperation({ summary: "Fetch the latest results from the ad platforms now" })
  refresh(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.refresh(u.id, id); }

  @Post(":id/auto-optimize") @ApiOperation({ summary: "Let AI optimise the campaign on every platform it runs on, within what's already approved" })
  autoOptimize(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: AutoOptimizeDto) { return this.ads.setAutoOptimize(u.id, id, dto.on); }

  @Post(":id/add-budget") @ApiOperation({ summary: "Add money and/or days to a running campaign (the extra is set aside from the wallet)" })
  addBudget(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: AddToLiveDto) { return this.ads.addToLive(u.id, id, dto.addInr ?? 0, dto.addDays ?? 0); }

  @Post(":id/versions/:n") @ApiOperation({ summary: "Pause or restart one text version's ad on Facebook/Instagram" })
  version(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("n", ParseIntPipe) n: number, @Body() dto: VersionDto) { return this.ads.setVersion(u.id, id, n, dto.on); }

  @Post(":id/duplicate") @ApiOperation({ summary: "Copy this campaign into a new draft" })
  duplicate(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.duplicate(u.id, id); }
}

/** Webhooks from Razorpay (payments) and Meta (leads from our ad forms). */
@ApiTags("webhooks")
@Controller("v1")
export class AdsWebhooksController {
  constructor(private readonly ads: AdsService) {}

  @Public() @Get("company") @Header("cache-control", "public, max-age=300") @ApiOperation({ summary: "Topsqill's public company details and ad prices, for the contact, pricing and refund pages" })
  company() { return this.ads.publicInfo(); }

  @Public() @Get("ads/landing/:id") @Header("cache-control", "no-store") @ApiOperation({ summary: "The public page behind an ad's link" })
  landing(@Param("id") id: string) { return this.ads.landing(id); }

  @Public() @Post("ads/landing/:id/enquiry") @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Header("cache-control", "no-store")
  @ApiOperation({ summary: "An enquiry from the ad page, without signing in" })
  landingEnquiry(@Param("id") id: string, @Body() dto: AdEnquiryDto) { return this.ads.landingEnquiry(id, dto); }

  @Public() @Post("payments/razorpay/webhook") @Header("cache-control", "no-store")
  razorpay(@Body() body: Record<string, unknown>, @Req() req: RawBodyRequest<{ headers: Record<string, string | string[] | undefined> }>) {
    const sig = req.headers["x-razorpay-signature"];
    return this.ads.razorpayWebhook(req.rawBody, Array.isArray(sig) ? sig[0] : sig, body);
  }

  /** Meta checks the webhook address once, with the verify word set in Admin → Ads. */
  @Public() @Get("ads/meta/webhook")
  async verify(@Query("hub.mode") mode: string, @Query("hub.verify_token") token: string, @Query("hub.challenge") challenge: string) {
    const expected = await this.ads.metaVerifyToken();
    if (mode === "subscribe" && expected && token === expected) return challenge;
    throw new ForbiddenException("Verification failed.");
  }

  @Public() @Post("ads/meta/webhook") @Header("cache-control", "no-store")
  async metaLeads(@Body() body: Record<string, unknown>, @Req() req: RawBodyRequest<{ headers: Record<string, string | string[] | undefined> }>) {
    const check = verifyMetaSignature(req.rawBody, req.headers["x-hub-signature-256"], env.META_APP_SECRET, isProd());
    if (!check.ok) {
      await this.ads.metaWebhookRefused(body, check.reason ?? "bad signature");
      throw new ForbiddenException(check.reason);
    }
    return this.ads.metaLeadWebhook(body);
  }
}

/** Admin: review campaigns, ad and payment settings, wallets. */
@ApiTags("admin")
@UseGuards(AdminGuard)
@Controller("v1/admin")
export class AdsAdminController {
  constructor(private readonly ads: AdsService) {}

  @Get("campaigns")
  queue(@Query("status") status?: string) { return this.ads.adminQueue(status ?? "review"); }

  @Post("campaigns/:id/decide") @ApiOperation({ summary: "Approve (creates the ads now) or reject (money goes back)" })
  decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: DecideDto) { return this.ads.decide(u.id, id, dto.decision, dto.note); }

  @Post("campaigns/:id/push-text") @ApiOperation({ summary: "Put the campaign's saved text on its running Meta ads (Meta reviews them again)" })
  pushText(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.pushText(u.id, id); }

  @Get("ads/settings")
  settings() { return this.ads.adminSettings(); }

  @Post("ads/settings")
  save(@CurrentUser() u: AuthUser, @Body() body: Record<string, unknown>) { return this.ads.saveSettings(u.id, body as never); }

  @Post("ads/check") @ApiOperation({ summary: "Go-live checklist: every Meta, Google and Razorpay connection, each problem with its fix" })
  check() { return this.ads.check(); }

  @Post("ads/meta/subscribe-page") @ApiOperation({ summary: "Subscribe Topsqill's Page to lead webhooks, then re-run the checklist" })
  subscribePage() { return this.ads.subscribePage(); }

  @Get("wallets")
  wallets(@Query("q") q?: string) { return this.ads.adminWallets(q); }

  @Post("wallets/:ownerId/adjust")
  adjust(@CurrentUser() u: AuthUser, @Param("ownerId") ownerId: string, @Body() dto: AdjustDto) { return this.ads.adjust(u.id, ownerId, dto.amountInr, dto.note); }

  @Get("wallets/invoices/:id")
  invoice(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.ads.invoice(u.id, id, true); }
}
