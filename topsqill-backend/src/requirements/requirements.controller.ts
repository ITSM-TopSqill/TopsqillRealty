import { Body, Controller, Get, Param, Post, Query, Delete, Patch } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { IsOptional, IsString, IsInt, IsIn, IsArray, IsBoolean, Min, Max, MaxLength } from "class-validator";
import { Type } from "class-transformer";
import { RequirementsService } from "./requirements.service";
import { CurrentUser, AuthUser, Public } from "../auth/public.decorator";

class CreateRequirementDto {
  @IsIn(["sale", "rent"]) purpose: "sale" | "rent";
  @IsString() city: string;
  @IsArray() localities: string[];
  @IsOptional() @IsString() kind?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10) bhk?: number;
  @IsOptional() @IsInt() minPrice?: number;
  @IsOptional() @IsInt() maxPrice?: number;
  @IsOptional() @IsInt() minArea?: number;
  @IsOptional() @IsString() timeline?: string;
  @IsOptional() @IsBoolean() needsLoan?: boolean;
  @IsOptional() @IsString() note?: string;
}
class UpdateRequirementDto {
  @IsOptional() @IsIn(["sale", "rent"]) purpose?: "sale" | "rent";
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) localities?: string[];
  @IsOptional() @IsString() kind?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10) bhk?: number | null;
  @IsOptional() @IsInt() minPrice?: number | null;
  @IsOptional() @IsInt() maxPrice?: number | null;
  @IsOptional() @IsInt() minArea?: number | null;
  @IsOptional() @IsString() timeline?: string;
  @IsOptional() @IsBoolean() needsLoan?: boolean;
  @IsOptional() @IsString() note?: string | null;
  /** Reopen a closed requirement. Closing is DELETE. */
  @IsOptional() @IsIn(["active", "closed"]) status?: "active" | "closed";
  /** Keep it open for another stretch. */
  @IsOptional() @IsBoolean() renew?: boolean;
}
class ListDto {
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsIn(["sale", "rent"]) purpose?: "sale" | "rent";
  @IsOptional() @Type(() => Number) @IsInt() bhk?: number;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

class OfferDto {
  @IsString() @MaxLength(36) listingId: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@ApiTags("requirements")
@Controller("v1/requirements")
export class RequirementsController {
  constructor(private readonly svc: RequirementsService) {}

  @Public() @Get() @ApiOperation({ summary: "The requirements board" })
  list(@Query() q: ListDto) { return this.svc.list(q); }

  @Get("mine")
  mine(@CurrentUser() user: AuthUser) { return this.svc.mine(user.id); }

  @Post() @ApiOperation({ summary: "Post what you are looking for" })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRequirementDto) { return this.svc.create(user.id, dto as any); }

  @Public() @Get(":id/matches") @ApiOperation({ summary: "Listings that match this requirement" })
  matches(@Param("id") id: string) { return this.svc.matches(id); }

  @Get(":id/my-listings") @ApiOperation({ summary: "\"I have a match\": my live listings, best fit first" })
  myCandidates(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.myCandidates(user.id, id); }

  @Post(":id/offer") @ApiOperation({ summary: "Offer one of my listings for this requirement (the buyer gets a message)" })
  offer(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: OfferDto) { return this.svc.offer(user.id, id, dto.listingId, dto.note); }

  @Post(":id/rematch")
  rematch(@Param("id") id: string) { return this.svc.recompute(id); }

  @Patch(":id") @ApiOperation({ summary: "Edit my requirement (matches are found again)" })
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateRequirementDto) { return this.svc.update(user.id, id, dto as Record<string, unknown>); }

  @Post(":id/close") @ApiOperation({ summary: "Close my requirement (it can be reopened)" })
  close(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.close(user.id, id); }

  @Delete(":id") @ApiOperation({ summary: "Delete my requirement for good, with its matches and wall post" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.remove(user.id, id); }
}
