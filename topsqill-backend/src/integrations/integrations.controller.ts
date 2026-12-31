import { Body, Controller, Delete, Get, Param, Post, Query, Req, UnauthorizedException, type RawBodyRequest } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsBoolean, IsIn, IsOptional, IsString, IsArray, MaxLength, MinLength, ArrayMaxSize, ArrayMinSize, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { WhatsAppService } from "./whatsapp.service";
import { MediaInboxService } from "./media-inbox.service";
import { InstagramService } from "./instagram.service";
import { FacebookService } from "./facebook.service";
import { YouTubeService, YOUTUBE_PRIVACY, type YouTubePost } from "./youtube.service";
import { SocialPostService, SOCIAL_TARGETS, type SocialTarget } from "./social-post.service";
import { CurrentUser, AuthUser, Public } from "../auth/public.decorator";
import { verifyMetaSignature } from "../common/meta-signature";
import { env, isProd } from "../common/env";

class ConnectWaDto {
  @IsString() wabaId: string;
  @IsString() phoneNumberId: string;
  @IsOptional() @IsString() displayNumber?: string;
  @IsString() token: string;
}
class SendWaDto {
  @IsString() to: string;
  @IsOptional() @IsString() @MaxLength(4000) body?: string;
  @IsOptional() @IsString() template?: string;
  @IsOptional() @IsArray() templateParams?: string[];
  @IsOptional() @IsString() leadId?: string;
}
class IgCallbackDto { @IsString() @MaxLength(2000) code: string; @IsString() @MaxLength(200) state: string; }
class IgImportDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) ids: string[]; }
class FbCallbackDto { @IsString() @MaxLength(2000) code: string; @IsString() @MaxLength(200) state: string; }
class FbImportDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) ids: string[]; }
class YtCallbackDto { @IsString() @MaxLength(2000) code: string; @IsString() @MaxLength(200) state: string; }
class YouTubePostDto {
  @IsString() @MinLength(1) @MaxLength(100) title: string;
  @IsIn(YOUTUBE_PRIVACY) privacy: YouTubePost["privacy"];
  @IsBoolean() madeForKids: boolean;
}
class SocialPostDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(40, { each: true }) mediaIds: string[];
  @IsOptional() @IsString() @MaxLength(2200) caption?: string;
  @IsArray() @ArrayMinSize(1) @IsIn(SOCIAL_TARGETS, { each: true }) targets: SocialTarget[];
  @IsOptional() @ValidateNested() @Type(() => YouTubePostDto) youtube?: YouTubePostDto;
}
class OptInDto {
  @IsString() phone: string;
  @IsIn(["lead form", "chat", "manual", "website"]) source: string;
  @IsOptional() @IsString() proof?: string;
}
class EmbeddedSignupDto {
  @IsString() @MaxLength(400) code: string;
  @IsString() @MaxLength(60) wabaId: string;
  @IsString() @MaxLength(60) phoneNumberId: string;
}

@ApiTags("integrations")
@Controller("v1")
export class IntegrationsController {
  constructor(
    private readonly wa: WhatsAppService,
    private readonly inbox: MediaInboxService,
    private readonly ig: InstagramService,
    private readonly fb: FacebookService,
    private readonly yt: YouTubeService,
    private readonly social: SocialPostService,
  ) {}

  /* ------------------- post to my own Facebook Page, Instagram and YouTube ------------------- */

  @Post("social/post") @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiOperation({ summary: "Publish my photos or video to my own Facebook Page, Instagram and YouTube channel" })
  socialPost(@CurrentUser() user: AuthUser, @Body() dto: SocialPostDto) { return this.social.start(user.id, dto); }

  @Get("social/post/:id") @ApiOperation({ summary: "How a post is going" })
  socialJob(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.social.job(user.id, id); }

  /* ------------------- my own photos and videos: WhatsApp, Instagram, Facebook ------------------- */

  @Post("whatsapp/link") @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiOperation({ summary: "A code to send from WhatsApp, to add that number to my account" })
  linkWhatsApp(@CurrentUser() user: AuthUser) { return this.inbox.linkCode(user.id); }

  @Get("whatsapp/inbox") @ApiOperation({ summary: "Topsqill's WhatsApp number that members send their photos and videos to" })
  async inboxInfo(@CurrentUser() user: AuthUser) {
    return { configured: this.inbox.configured, number: await this.inbox.number(), myPhone: await this.inbox.phoneOf(user.id) };
  }

  @Get("instagram/status")
  igStatus(@CurrentUser() user: AuthUser) { return this.ig.status(user.id); }

  @Get("instagram/authorize") @ApiOperation({ summary: "The Instagram login link to connect my account" })
  igAuthorize(@CurrentUser() user: AuthUser, @Query("post") post?: string) { return this.ig.authorizeUrl(user.id, post === "1"); }

  @Post("instagram/callback") @ApiOperation({ summary: "Finish connecting Instagram (called by the website after Instagram's login)" })
  igCallback(@CurrentUser() user: AuthUser, @Body() dto: IgCallbackDto) { return this.ig.connect(user.id, dto.code, dto.state); }

  @Delete("instagram")
  igDisconnect(@CurrentUser() user: AuthUser) { return this.ig.disconnect(user.id); }

  @Get("instagram/media") @ApiOperation({ summary: "My Instagram posts and reels, to pick from" })
  igMedia(@CurrentUser() user: AuthUser, @Query("after") after?: string) { return this.ig.media(user.id, after); }

  @Post("instagram/import") @ApiOperation({ summary: "Copy picked Instagram photos and videos into my Topsqill media" })
  igImport(@CurrentUser() user: AuthUser, @Body() dto: IgImportDto) { return this.ig.import(user.id, dto.ids); }

  @Get("youtube/status")
  ytStatus(@CurrentUser() user: AuthUser) { return this.yt.status(user.id); }

  @Get("youtube/authorize") @ApiOperation({ summary: "Google's sign-in link to connect my YouTube channel" })
  ytAuthorize(@CurrentUser() user: AuthUser) { return this.yt.authorizeUrl(user.id); }

  @Post("youtube/callback") @ApiOperation({ summary: "Finish connecting YouTube (called by the website after Google's sign-in)" })
  ytCallback(@CurrentUser() user: AuthUser, @Body() dto: YtCallbackDto) { return this.yt.connect(user.id, dto.code, dto.state); }

  @Delete("youtube")
  ytDisconnect(@CurrentUser() user: AuthUser) { return this.yt.disconnect(user.id); }

  @Get("facebook/status")
  fbStatus(@CurrentUser() user: AuthUser) { return this.fb.status(user.id); }

  @Get("facebook/authorize") @ApiOperation({ summary: "The Facebook login link to connect my Page" })
  fbAuthorize(@CurrentUser() user: AuthUser, @Query("post") post?: string) { return this.fb.authorizeUrl(user.id, post === "1"); }

  @Post("facebook/callback") @ApiOperation({ summary: "Finish connecting Facebook (called by the website after Facebook's login)" })
  fbCallback(@CurrentUser() user: AuthUser, @Body() dto: FbCallbackDto) { return this.fb.connect(user.id, dto.code, dto.state); }

  @Delete("facebook")
  fbDisconnect(@CurrentUser() user: AuthUser) { return this.fb.disconnect(user.id); }

  @Get("facebook/media") @ApiOperation({ summary: "My Facebook Page's photos and videos, to pick from" })
  fbMedia(@CurrentUser() user: AuthUser) { return this.fb.media(user.id); }

  @Post("facebook/import") @ApiOperation({ summary: "Copy picked Facebook photos and videos into my Topsqill media" })
  fbImport(@CurrentUser() user: AuthUser, @Body() dto: FbImportDto) { return this.fb.import(user.id, dto.ids); }

  /* -------------------------------- whatsapp -------------------------------- */

  @Get("whatsapp/account")
  waAccount(@CurrentUser() user: AuthUser) { return this.wa.account(user.id); }

  @Get("whatsapp/embedded-config") @ApiOperation({ summary: "What the Connect WhatsApp Business button needs (no secrets)" })
  embeddedConfig() { return this.wa.embeddedConfig(); }

  @Post("whatsapp/embedded-callback") @ApiOperation({ summary: "Finish connecting my own WhatsApp Business number (Embedded Signup)" })
  embeddedCallback(@CurrentUser() user: AuthUser, @Body() dto: EmbeddedSignupDto) { return this.wa.connectViaEmbeddedSignup(user.id, dto); }

  @Delete("whatsapp")
  disconnectWa(@CurrentUser() user: AuthUser) { return this.wa.disconnect(user.id); }

  @Post("whatsapp/connect") @ApiOperation({ summary: "Connect by pasting credentials directly (advanced; most should use Embedded Signup)" })
  connectWa(@CurrentUser() user: AuthUser, @Body() dto: ConnectWaDto) { return this.wa.connect(user.id, dto); }

  @Post("whatsapp/opt-in")
  optIn(@CurrentUser() user: AuthUser, @Body() dto: OptInDto) { return this.wa.recordOptIn(user.id, dto.phone, dto.source, dto.proof); }

  @Post("whatsapp/send")
  send(@CurrentUser() user: AuthUser, @Body() dto: SendWaDto) { return this.wa.send(user.id, dto); }

  @Get("whatsapp/history/:leadId")
  history(@CurrentUser() user: AuthUser, @Param("leadId") leadId: string) { return this.wa.history(user.id, leadId); }

  /** Meta verifies the webhook once with a challenge. */
  @Public() @Get("whatsapp/webhook")
  verify(@Query("hub.mode") mode: string, @Query("hub.verify_token") token: string, @Query("hub.challenge") challenge: string) {
    // An unset token must never match a request that simply omits it.
    const expected = env.WHATSAPP_VERIFY_TOKEN;
    return mode === "subscribe" && !!expected && token === expected ? challenge : { ok: false };
  }

  /**
   * Incoming messages and delivery statuses. Anyone on the internet can reach
   * this URL, so only calls signed by Meta are processed: an unsigned call
   * could otherwise create leads and record WhatsApp consent for any number.
   */
  @Public() @Post("whatsapp/webhook")
  async webhook(@Body() body: Record<string, unknown>, @Req() req: RawBodyRequest<{ headers: Record<string, string | string[] | undefined> }>) {
    const check = verifyMetaSignature(req.rawBody, req.headers["x-hub-signature-256"], env.META_APP_SECRET, isProd());
    if (!check.ok) throw new UnauthorizedException(`Webhook rejected: ${check.reason}.`);
    // Messages to Topsqill's own number are members sending their photos and videos.
    // (Or anyone else writing to us.) Meta may put several changes in one call.
    const values = ((body as any)?.entry ?? []).flatMap((e: any) => (e?.changes ?? []).map((c: any) => c?.value)).filter(Boolean);
    const ours = values.filter((v: any) => this.inbox.isOurNumber(v.metadata?.phone_number_id));
    if (ours.length) {
      for (const v of ours) await this.inbox.receive(v);
      return { ok: true };
    }
    return this.wa.handleWebhook(null, body);
  }
}
