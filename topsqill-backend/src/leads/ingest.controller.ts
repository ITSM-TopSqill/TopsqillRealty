import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, Header, UnauthorizedException, type RawBodyRequest } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { IngestService } from "./ingest.service";
import { CurrentUser, AuthUser, Public } from "../auth/public.decorator";
import { verifyMetaSignature } from "../common/meta-signature";
import { env, isProd } from "../common/env";

class CreateSourceDto {
  @IsIn(["website", "meta", "google", "linkedin", "whatsapp", "portal_99acres", "portal_magicbricks", "portal_housing", "call", "other"])
  source: string;
  @IsString() @MaxLength(80) name: string;
  @IsOptional() @IsIn(["owner", "round_robin", "locality"]) assignRule?: string;
  /** The business its leads land on; omitted = my real estate business. */
  @IsOptional() @IsString() @MaxLength(36) businessId?: string;
}
class UpdateSourceDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsIn(["owner", "round_robin", "locality"]) assignRule?: string;
}

type Headers = { headers: Record<string, string | string[] | undefined> };
/** The partner's key: X-Api-Key, or Authorization: Bearer <key>. */
function keyOf(req: Headers) {
  const x = req.headers["x-api-key"];
  if (typeof x === "string" && x.trim()) return x.trim();
  const a = req.headers["authorization"];
  const m = typeof a === "string" ? /^Bearer\s+(.+)$/i.exec(a.trim()) : null;
  return m?.[1];
}

@ApiTags("lead sources")
@Controller("v1")
export class IngestController {
  constructor(private readonly svc: IngestService) {}

  @Get("lead-sources") @ApiOperation({ summary: "My connected lead sources (one business's with ?business=)" })
  list(@CurrentUser() user: AuthUser, @Query("business") business?: string) { return this.svc.listSources(user.id, business || undefined); }

  @Post("lead-sources") @ApiOperation({ summary: "Connect a source and get its webhook URL and API key" })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSourceDto) {
    return this.svc.createSource(user.id, dto.source, dto.name, {}, dto.assignRule ?? "owner", dto.businessId);
  }

  @Patch("lead-sources/:id") @ApiOperation({ summary: "Pause/resume a source, rename it or change who gets its leads" })
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateSourceDto) { return this.svc.updateSource(user.id, id, dto); }

  @Post("lead-sources/:id/rotate") @ApiOperation({ summary: "Replace the key; the old one stops working at once" })
  rotate(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.rotateKey(user.id, id); }

  @Delete("lead-sources/:id") @ApiOperation({ summary: "Remove a source; leads it brought stay" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.removeSource(user.id, id); }

  /* ------------------------- the partner API (portals, tools) ------------------------- */

  @Public() @Get("partner/ping") @Header("cache-control", "no-store")
  @ApiOperation({ summary: "Partner API: check a key (X-Api-Key header) and see which business it delivers to" })
  ping(@Req() req: Headers) { return this.svc.partnerPing(keyOf(req)); }

  @Public() @Post("partner/leads") @HttpCode(201) @Header("cache-control", "no-store")
  @ApiOperation({ summary: "Partner API: send one lead, or { leads: [...] } up to 50, with the key in X-Api-Key" })
  partnerLeads(@Req() req: Headers, @Body() body: Record<string, unknown>) { return this.svc.partnerLeads(keyOf(req), body ?? {}); }

  @Get("lead-sources/:id/events")
  events(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.events(user.id, id); }

  /** Meta verifies a new webhook by calling it with a challenge. */
  @Public() @Get("ingest/meta/:key")
  verify(@Query("hub.mode") mode: string, @Query("hub.verify_token") token: string, @Query("hub.challenge") challenge: string, @Param("key") key: string) {
    if (mode === "subscribe" && token === key) return challenge;
    return { ok: false };
  }

  /**
   * One endpoint for every platform. The key in the URL identifies the member,
   * so no sign-in is needed. Meta's calls must carry a valid signature over the
   * raw body; in production they are refused until META_APP_SECRET is set.
   */
  @Public() @Post("ingest/:source/:key") @Header("cache-control", "no-store")
  async ingest(@Param("source") source: string, @Param("key") key: string, @Body() body: Record<string, unknown>, @Req() req: RawBodyRequest<{ headers: Record<string, string | string[] | undefined> }>) {
    if (source === "meta") {
      const check = verifyMetaSignature(req.rawBody, req.headers["x-hub-signature-256"], env.META_APP_SECRET, isProd());
      if (!check.ok) throw new UnauthorizedException(`Webhook rejected: ${check.reason}.`);
    }
    return this.svc.handle(source, key, body ?? {});
  }
}
