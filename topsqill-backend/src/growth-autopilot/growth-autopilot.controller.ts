import { Body, Controller, Get, Param, Patch } from "@nestjs/common";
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

  @Get(":businessId/journey") @ApiOperation({ summary: "Every autopilot step, where it is now and what each step produced" })
  journey(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string) { return this.svc.journey(u.id, businessId); }

  @Get(":businessId") @ApiOperation({ summary: "Autopilot for this business: on or off, the monthly limit, the current campaign and what it did" })
  status(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string) { return this.svc.status(u.id, businessId); }

  @Patch(":businessId") @ApiOperation({ summary: "The one switch: research, ads, launch and optimisation on their own, within a monthly limit" })
  set(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string, @Body() dto: SetAutopilotDto) { return this.svc.setEnabled(u.id, businessId, dto); }
}
