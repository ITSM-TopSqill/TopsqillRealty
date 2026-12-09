import { Body, Controller, Get, Param, Patch, Post } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { IsBoolean, IsInt, IsOptional, Max, Min } from "class-validator";
import { Type } from "class-transformer";
import { GrowthAutopilotService } from "./growth-autopilot.service";
import { CurrentUser, AuthUser } from "../auth/public.decorator";

class SetAutopilotDto {
  @IsBoolean() enabled: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(5000) @Max(10_000_000) monthlyInr?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(7) @Max(90) days?: number;
}

@ApiTags("autopilot")
@Controller("v1/autopilot")
export class GrowthAutopilotController {
  constructor(private readonly svc: GrowthAutopilotService) {}

  @Get("campaigns/:campaignId") @ApiOperation({ summary: "Whether autopilot manages this campaign, and whether it can be handed over" })
  campaignState(@CurrentUser() u: AuthUser, @Param("campaignId") id: string) { return this.svc.campaignState(u.id, id); }

  @Post("campaigns/:campaignId/hand-over") @ApiOperation({ summary: "Hand a running campaign to autopilot: optimised, ended early if failing, followed by a fresh one, counted in the limit" })
  handOver(@CurrentUser() u: AuthUser, @Param("campaignId") id: string) { return this.svc.handOver(u.id, id); }

  @Post("campaigns/:campaignId/take-back") @ApiOperation({ summary: "Take a campaign back from autopilot; it keeps running as it is" })
  takeBack(@CurrentUser() u: AuthUser, @Param("campaignId") id: string) { return this.svc.takeBack(u.id, id); }

  @Get(":businessId/journey") @ApiOperation({ summary: "Every autopilot step, where it is now and what each step produced" })
  journey(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string) { return this.svc.journey(u.id, businessId); }

  @Get(":businessId") @ApiOperation({ summary: "Autopilot for this business: on or off, the monthly limit, the current campaign and what it did" })
  status(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string) { return this.svc.status(u.id, businessId); }

  @Patch(":businessId") @ApiOperation({ summary: "The one switch: research, ads, launch and optimisation on their own, within a monthly limit" })
  set(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string, @Body() dto: SetAutopilotDto) { return this.svc.setEnabled(u.id, businessId, dto); }
}
