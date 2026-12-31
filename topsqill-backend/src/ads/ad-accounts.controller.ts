import { Body, Controller, Delete, Get, Param, Post, UseGuards } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsOptional, IsString, Matches } from "class-validator";
import { AdAccountsService } from "./ad-accounts.service";
import { CurrentUser, AuthUser } from "../auth/public.decorator";
import { AdminGuard } from "../auth/jwt.guard";

class PageDto { @IsString() @Matches(/^\d{5,25}$/, { message: "Enter the Page ID: it's a number." }) pageId: string; }
class AccountDto { @IsString() @Matches(/^(act_)?\d[\d-]{4,25}$/, { message: "Enter the ad account's number." }) accountId: string; @IsOptional() @IsIn(["meta", "google"]) platform?: "meta" | "google"; }
class AssignDto { @IsOptional() @IsString() @Matches(/^(act_)?\d[\d-]{4,25}$/, { message: "Enter the ad account's number." }) accountId?: string; @IsOptional() @IsIn(["meta", "google"]) platform?: "meta" | "google"; }

/** The Facebook Page a campaign's ads show under. */
@ApiTags("campaigns")
@Controller("v1/campaigns/:id/ad-page")
export class AdPageController {
  constructor(private readonly svc: AdAccountsService) {}
  @Get() @ApiOperation({ summary: "The Facebook Page this campaign's business advertises as, and my Pages to choose from" })
  get(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.page(u.id, id); }
  @Post() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @ApiOperation({ summary: "Use one of my Facebook Pages for this business's ads" })
  choose(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: PageDto) { return this.svc.choosePage(u.id, id, dto.pageId); }
  @Post("check") @Throttle({ default: { limit: 20, ttl: 60_000 } }) @ApiOperation({ summary: "Look now whether the Page was approved" })
  check(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.recheckPage(u.id, id); }
  @Delete() @ApiOperation({ summary: "Stop using my Page for ads" })
  drop(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.dropPage(u.id, id); }
}

/** Admin: each business's Meta and Google ad accounts, its payment, and spare accounts. */
@ApiTags("admin")
@UseGuards(AdminGuard)
@Controller("v1/admin/ad-accounts")
export class AdAccountsAdminController {
  constructor(private readonly svc: AdAccountsService) {}
  @Get() list() { return this.svc.adminList(); }
  @Post("refresh") refresh() { return this.svc.refresh(); }
  @Post("spares") @ApiOperation({ summary: "Keep an ad account ready for the next business" })
  spare(@CurrentUser() u: AuthUser, @Body() dto: AccountDto) { return this.svc.addSpare(u.id, dto.accountId, dto.platform); }
  @Post(":advertiserId") @ApiOperation({ summary: "Give a business its own ad account (a named one, a spare, or a new one)" })
  assign(@CurrentUser() u: AuthUser, @Param("advertiserId") id: string, @Body() dto: AssignDto) { return this.svc.assign(u.id, id, dto.accountId, dto.platform); }
  @Post(":advertiserId/page") @ApiOperation({ summary: "Ask for a business's Facebook Page by its ID" })
  page(@CurrentUser() u: AuthUser, @Param("advertiserId") id: string, @Body() dto: PageDto) { return this.svc.setPage(u.id, id, dto.pageId); }
}
