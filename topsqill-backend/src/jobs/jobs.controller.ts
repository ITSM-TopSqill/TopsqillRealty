import { Body, Controller, Get, Param, Post, Query, Patch, Delete } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { IsIn, IsInt, IsOptional, IsString, IsArray, IsBoolean, MaxLength, Min, Max } from "class-validator";
import { Type } from "class-transformer";
import { JobsService, JOB_CATEGORIES } from "./jobs.service";
import { CurrentUser, AuthUser, Public } from "../auth/public.decorator";
import { assertSeller } from "../auth/roles";

class DraftDto {
  @IsString() @MaxLength(600) request: string;
  @IsOptional() @IsString() company?: string;
  @IsString() city: string;
}
class CreateJobDto {
  @IsString() @MaxLength(120) title: string;
  @IsIn(JOB_CATEGORIES as unknown as string[]) category: string;
  @IsString() city: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() locality?: string;
  @IsOptional() @IsString() employment?: string;
  @IsOptional() @IsString() workMode?: string;
  @IsOptional() @IsInt() openings?: number;
  @IsOptional() @IsInt() expMin?: number;
  @IsOptional() @IsInt() expMax?: number;
  @IsOptional() salaryMin?: number;
  @IsOptional() salaryMax?: number;
  @IsOptional() @IsBoolean() incentives?: boolean;
  @IsOptional() @IsArray() skills?: string[];
  @IsOptional() @IsString() summary?: string;
  @IsOptional() @IsArray() responsibilities?: string[];
  @IsOptional() @IsArray() requirements?: string[];
  /** Which of my businesses is hiring. Required for business sellers; dealers/builders may omit it. */
  @IsOptional() @IsString() businessId?: string;
}
class UpdateJobDto {
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsIn(JOB_CATEGORIES as unknown as string[]) category?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() locality?: string | null;
  @IsOptional() @IsString() employment?: string;
  @IsOptional() @IsString() workMode?: string;
  @IsOptional() @IsInt() @Min(1) openings?: number;
  @IsOptional() @IsInt() @Min(0) expMin?: number;
  @IsOptional() @IsInt() @Min(0) expMax?: number;
  @IsOptional() salaryMin?: number | null;
  @IsOptional() salaryMax?: number | null;
  @IsOptional() @IsBoolean() incentives?: boolean;
  @IsOptional() @IsArray() skills?: string[];
  @IsOptional() @IsString() summary?: string;
  @IsOptional() @IsArray() responsibilities?: string[];
  @IsOptional() @IsArray() requirements?: string[];
  /** Close a filled role (it leaves the jobs board), or reopen it. */
  @IsOptional() @IsIn(["open", "paused", "closed"]) status?: "open" | "paused" | "closed";
  @IsOptional() @IsString() businessId?: string;
}
class ApplyDto {
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsInt() yearsExperience?: number;
  @IsOptional() @IsString() noticePeriod?: string;
}
class ListDto {
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
  @IsOptional() @IsString() businessId?: string;
}
class MineDto { @IsOptional() @IsString() business?: string; }
class AppStatusDto { @IsIn(["viewed", "shortlisted", "rejected", "hired"]) status: "viewed" | "shortlisted" | "rejected" | "hired"; }

@ApiTags("jobs")
@Controller("v1/jobs")
export class JobsController {
  constructor(private readonly svc: JobsService) {}

  @Public() @Get() @ApiOperation({ summary: "Search real estate jobs" })
  list(@Query() q: ListDto) { return this.svc.list(q); }

  @Get("applications/mine")
  mine(@CurrentUser() user: AuthUser) { return this.svc.myApplications(user.id); }

  @Get("mine") @ApiOperation({ summary: "My own job posts, optionally one business's (or business=realestate)" })
  myJobs(@CurrentUser() user: AuthUser, @Query() q: MineDto) { return this.svc.mine(user.id, q.business); }

  @Public() @Get(":id")
  get(@Param("id") id: string) { return this.svc.getWithBusiness(id); }

  @Post("draft") @ApiOperation({ summary: "Write a job post from one line" })
  draft(@CurrentUser() user: AuthUser, @Body() dto: DraftDto) {
    return this.svc.draft(user.id, dto.request, dto.company ?? "Our company", dto.city);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateJobDto) { assertSeller(user, "post a job"); return this.svc.create(user, dto as never); }

  @Patch(":id") @ApiOperation({ summary: "Edit, close or reopen my job post" })
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateJobDto) { return this.svc.update(user, id, dto as Record<string, unknown>); }

  @Delete(":id") @ApiOperation({ summary: "Delete my job post, with its applications" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.remove(user.id, id); }

  @Get(":id/fit") @ApiOperation({ summary: "How well I match this role" })
  fit(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.fit(user.id, id); }

  @Post(":id/apply")
  apply(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ApplyDto) { return this.svc.apply(user.id, id, dto); }

  @Get(":id/applicants")
  applicants(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.applicants(user.id, id); }

  @Post("applications/:id/status")
  status(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: AppStatusDto) {
    return this.svc.setApplicationStatus(user.id, id, dto.status);
  }
}
