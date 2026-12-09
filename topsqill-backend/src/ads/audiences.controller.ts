import { Body, Controller, Delete, Get, Param, Post, Query } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { AudiencesService } from "./audiences.service";
import { CurrentUser, AuthUser } from "../auth/public.decorator";

class SourceDto {
  @IsOptional() @IsString() @MaxLength(40) businessId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) stages?: string[];
  @IsOptional() @IsBoolean() qualifiedOnly?: boolean;
  @IsOptional() @IsString() @MaxLength(40) campaignId?: string;
}
class PreviewDto { @ValidateNested() @Type(() => SourceDto) source: SourceDto; }
class CreateAudienceDto {
  @IsString() @MaxLength(120) name: string;
  @ValidateNested() @Type(() => SourceDto) source: SourceDto;
  @IsBoolean() consent: boolean;
}
class LookalikeDto { @IsInt() @Min(1) @Max(10) ratioPct: number; }

/** A member's own audiences for Facebook/Instagram ads: lists built from their leads, and lookalikes. */
@ApiTags("audiences")
@Controller("v1/audiences")
export class AudiencesController {
  constructor(private readonly svc: AudiencesService) {}

  @Get() @ApiOperation({ summary: "My audiences (optionally for one business)" })
  list(@CurrentUser() u: AuthUser, @Query("business") business?: string) { return this.svc.list(u.id, business || undefined); }

  @Post("preview") @ApiOperation({ summary: "How many of my leads a choice would include (nothing is sent)" })
  preview(@CurrentUser() u: AuthUser, @Body() dto: PreviewDto) { return this.svc.preview(u.id, dto.source); }

  @Post() @ApiOperation({ summary: "Build a customer list from my leads (hashed) on Facebook" })
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateAudienceDto) { return this.svc.create(u.id, dto); }

  @Post("form-dropoffs/:campaignId") @ApiOperation({ summary: "People who opened a campaign's lead form but didn't send it" })
  formDropoffs(@CurrentUser() u: AuthUser, @Param("campaignId") id: string) { return this.svc.fromFormDropoffs(u.id, id); }

  @Post(":id/lookalike") @ApiOperation({ summary: "People most like this list (1-10% of India)" })
  lookalike(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: LookalikeDto) { return this.svc.lookalike(u.id, id, dto.ratioPct); }

  @Post(":id/refresh") @ApiOperation({ summary: "Send the list again from my current leads" })
  refresh(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.refresh(u.id, id); }

  @Delete(":id")
  remove(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.remove(u.id, id); }
}
