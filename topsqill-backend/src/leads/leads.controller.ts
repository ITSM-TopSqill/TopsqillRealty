import { Body, Controller, Get, Param, Post, Query, Delete } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { IsIn, IsOptional, IsString, IsInt, MaxLength, IsBoolean, IsEmail } from "class-validator";
import { LeadsService, Stage } from "./leads.service";
import { CurrentUser, AuthUser } from "../auth/public.decorator";

class CreateLeadDto {
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() sourceDetail?: string;
  @IsOptional() @IsString() listingId?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() locality?: string;
  @IsOptional() @IsInt() budgetMin?: number;
  @IsOptional() @IsInt() budgetMax?: number;
  @IsOptional() @IsString() timeline?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsBoolean() otpVerified?: boolean;
  /** File it under one of my businesses; omitted = my real estate group. */
  @IsOptional() @IsString() businessId?: string;
}
class ScopeDto {
  @IsOptional() @IsString() assignee?: string;
  /** A business id I own, or "realestate" for my leads with no business. */
  @IsOptional() @IsString() @MaxLength(36) business?: string;
}
class StageDto { @IsIn(["new", "contacted", "site_visit", "negotiation", "booked", "lost"]) stage: Stage; }
class NoteDto {
  @IsString() @MaxLength(2000) body: string;
  @IsOptional() @IsIn(["note", "call", "whatsapp", "email", "visit"]) kind?: string;
}
class AssignDto { @IsString() assigneeId: string; }
class ContactDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(16) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
}

@ApiTags("leads")
@Controller("v1/leads")
export class LeadsController {
  constructor(private readonly svc: LeadsService) {}

  @Get() @ApiOperation({ summary: "My CRM board, grouped by stage" })
  board(@CurrentUser() user: AuthUser, @Query() q: ScopeDto) {
    return this.svc.board(user.id, q.assignee, q.business);
  }

  @Get("stats")
  stats(@CurrentUser() user: AuthUser, @Query() q: ScopeDto) { return this.svc.stats(user.id, q.business); }

  @Get(":id/locate") @ApiOperation({ summary: "Which business (if any) a lead belongs to - resolves old /leads?lead= links" })
  locate(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.locate(user.id, id); }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.get(user.id, id); }

  @Post() @ApiOperation({ summary: "Add a lead by hand" })
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateLeadDto) {
    const businessId = dto.businessId && dto.businessId !== "realestate" ? dto.businessId : undefined;
    if (businessId) await this.svc.scopeWhere(user.id, businessId);
    return this.svc.capture(user.id, { ...dto, businessId, source: dto.source ?? "manual" });
  }

  @Post(":id/stage")
  stage(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: StageDto) {
    return this.svc.setStage(user.id, id, dto.stage);
  }

  @Post(":id/assign")
  assign(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: AssignDto) {
    return this.svc.assign(user.id, id, dto.assigneeId);
  }

  @Post(":id/activity")
  note(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: NoteDto) {
    return this.svc.note(user.id, id, dto.body, dto.kind);
  }

  @Delete(":id") @ApiOperation({ summary: "Delete this lead and its history" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.remove(user.id, id); }

  @Post(":id/contact") @ApiOperation({ summary: "Add or correct this lead's name, phone or email" })
  contact(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ContactDto) {
    return this.svc.setContact(user.id, id, dto);
  }
}
