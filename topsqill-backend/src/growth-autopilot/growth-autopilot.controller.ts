import { Body, Controller, Delete, Get, Param, Post } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";
import { GrowthAutopilotService } from "./growth-autopilot.service";
import { CurrentUser, AuthUser } from "../auth/public.decorator";

class BuildDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(10_000_000) budgetInr: number;
  @Type(() => Number) @IsInt() @Min(7) @Max(90) days: number;
  /** Also run it on YouTube, playing this YouTube video. */
  @IsOptional() @IsString() @MaxLength(300) youtubeUrl?: string;
}

class AddMediaDto {
  @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) mediaIds: string[];
}

@ApiTags("autopilot")
@Controller("v1/autopilot")
export class GrowthAutopilotController {
  constructor(private readonly svc: GrowthAutopilotService) {}

  @Get(":businessId/media") @ApiOperation({ summary: "Photos and videos autopilot can use in ads: which run now, which the next campaign gets, how often each was used" })
  media(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string) { return this.svc.adMedia(u.id, businessId); }

  @Post(":businessId/media") @ApiOperation({ summary: "Add uploaded photos/videos to the business gallery for ads" })
  addMedia(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string, @Body() dto: AddMediaDto) { return this.svc.addAdMedia(u.id, businessId, dto.mediaIds); }

  @Delete(":businessId/media/:mediaId") @ApiOperation({ summary: "Take a photo/video out of the business gallery" })
  removeMedia(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string, @Param("mediaId") mediaId: string) { return this.svc.removeAdMedia(u.id, businessId, mediaId); }

  @Get(":businessId/journey") @ApiOperation({ summary: "Every autopilot step, where it is now and what each step produced" })
  journey(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string) { return this.svc.journey(u.id, businessId); }

  @Get(":businessId") @ApiOperation({ summary: "Build with AI for this business: a build in progress, the AI-built campaign running now, and what happened" })
  status(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string) { return this.svc.status(u.id, businessId); }

  @Post(":businessId/build") @ApiOperation({ summary: "One click, one campaign: research, strategy, ads, best photos/videos, money set aside and launch, with AI optimisation on" })
  build(@CurrentUser() u: AuthUser, @Param("businessId") businessId: string, @Body() dto: BuildDto) { return this.svc.build(u.id, businessId, dto); }
}
