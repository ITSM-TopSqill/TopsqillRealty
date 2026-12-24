import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Min, Max, MaxLength, ArrayMaxSize, IsNumber, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { BusinessService } from "./business.service";
import { GenericCampaignsService } from "./generic-campaigns.service";
import { BusinessListingsService } from "./business-listings.service";
import { BusinessRequirementsService } from "./business-requirements.service";
import { BusinessListingBulkService } from "./listing-bulk.service";
import { assembleUpload, putChunk, startUpload } from "./video-upload";
import { stockPhotoBytes } from "./stock-photos";
import { INDUSTRIES, type Sector } from "./industries";
import { EXPIRY_CHOICES } from "./requirement-expiry";
import { CurrentUser, AuthUser, Public } from "../auth/public.decorator";
import { assertSeller } from "../auth/roles";

const INDUSTRY_IDS = INDUSTRIES.map((i) => i.id);
const SECTORS = [...new Set(INDUSTRIES.map((i) => i.sector))];

class PublicBusinessesQueryDto {
  @IsOptional() @IsIn(SECTORS) sector?: Sector;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

class PublicListingsQueryDto {
  @IsOptional() @IsIn(SECTORS) sector?: Sector;
  @IsOptional() @IsString() businessId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
  @IsOptional() @IsString() @MaxLength(40) field?: string;
  @IsOptional() @IsString() @MaxLength(40) value?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) minPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) maxPrice?: number;
}

class SectorFieldsQueryDto {
  @IsIn(SECTORS) sector: Sector;
}

class DescribeDto { @IsString() @MaxLength(1500) description: string; }
class WebsiteImageDto { @IsString() @MaxLength(2000) url: string; @IsOptional() @IsBoolean() thumb?: boolean; }
class AiImagesDto {
  @IsOptional() @IsString() @MaxLength(80) industryId?: string;
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) products?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(1000) prompt?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(3) count?: number;
}
class EnhanceImageDto {
  @IsString() @MaxLength(2_100_000) image: string;
  @IsOptional() @IsString() @MaxLength(600) prompt?: string;
  /** "enhance" (default) only retouches; "edit" follows the instruction, e.g. change the background. */
  @IsOptional() @IsIn(["enhance", "edit"]) mode?: "enhance" | "edit";
  @Type(() => Number) @IsInt() @Min(64) @Max(8000) width: number;
  @Type(() => Number) @IsInt() @Min(64) @Max(8000) height: number;
}
class PhotoIdeasDto {
  @IsOptional() @IsString() @MaxLength(80) industryId?: string;
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) products?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
}

class LocationDto {
  @IsOptional() @IsString() @MaxLength(80) label?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(120) city?: string;
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number | null;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number | null;
}
class CreateBusinessDto {
  @IsString() @MaxLength(160) name: string;
  @IsIn(INDUSTRY_IDS) industryId: string;
  @IsOptional() @IsString() @MaxLength(120) businessModel?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(2000) products?: string;
  @IsOptional() @IsString() @MaxLength(1000) targetSegments?: string;
  @IsOptional() @IsString() @MaxLength(500) geographicMarkets?: string;
  @IsOptional() @IsString() @MaxLength(1000) pricingNotes?: string;
  @IsOptional() @IsString() @MaxLength(120) revenueModel?: string;
  @IsOptional() @IsString() @MaxLength(1000) acquisitionGoals?: string;
  @IsOptional() @IsString() @MaxLength(60) salesCycle?: string;
  @IsOptional() @IsInt() @Min(1) marketingBudgetInr?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) existingChannels?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) mediaIds?: string[];
  @IsOptional() @IsString() @MaxLength(120) city?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsString() @MaxLength(80) registrationNo?: string;
  @IsOptional() @IsInt() @Min(1800) foundedYear?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) socialLinks?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => LocationDto) locations?: LocationDto[];
}

class UpdateBusinessDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsIn(INDUSTRY_IDS) industryId?: string;
  @IsOptional() @IsString() @MaxLength(120) businessModel?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(2000) products?: string;
  @IsOptional() @IsString() @MaxLength(1000) targetSegments?: string;
  @IsOptional() @IsString() @MaxLength(500) geographicMarkets?: string;
  @IsOptional() @IsString() @MaxLength(1000) acquisitionGoals?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) mediaIds?: string[];
  @IsOptional() @IsString() @MaxLength(120) city?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsString() @MaxLength(80) registrationNo?: string;
  @IsOptional() @IsInt() @Min(1800) foundedYear?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) socialLinks?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => LocationDto) locations?: LocationDto[];
}

class BusinessStatusDto { @IsIn(["active", "paused"]) status: "active" | "paused"; }

class EnquiryDto {
  @IsString() @MaxLength(2000) message: string;
  @IsOptional() @IsString() businessListingId?: string;
  @IsOptional() @IsString() @MaxLength(16) phone?: string;
  /** The ad the buyer came from (the ?ad= on an ad's link), so the lead counts toward it. */
  @IsOptional() @IsString() @MaxLength(36) campaignId?: string;
  /** Which platform's ad (utm_source on the ad link). */
  @IsOptional() @IsString() @MaxLength(12) adSource?: string;
}

class CreateGenericCampaignDto {
  @IsString() businessId: string;
  @IsOptional() @IsString() businessListingId?: string;
  @IsString() @MaxLength(160) name: string;
  @IsString() @MaxLength(60) objective: string;
  @IsString() @MaxLength(80) conversionEvent: string;
  @IsInt() @Min(1) budgetInr: number;
  @IsOptional() @IsInt() @Min(3) days?: number;
  @IsOptional() @IsString() @MaxLength(400) notes?: string;
}

class CreateBusinessListingDto {
  @IsString() businessId: string;
  @IsString() @MaxLength(160) name: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsObject() fields: Record<string, unknown>;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) mediaIds?: string[];
}

class ImportPreviewDto {
  @IsIn(["csv", "excel", "pdf"]) kind: "csv" | "excel" | "pdf";
  /** The file's bytes, base64 encoded (about 1 MB at most). */
  @IsString() @MaxLength(1_700_000) data: string;
}

class ImportVideoDto {
  /** The video file, base64 encoded (up to 15 MB before encoding). */
  @IsString() @MaxLength(21_000_000) data: string;
}

class ImportCombinedDto {
  /** Optional video, base64 encoded (up to 10 MB before encoding). */
  @IsOptional() @IsString() @MaxLength(14_000_000) video?: string;
  /** Up to four photos, base64 encoded, each under 2 MB before encoding. */
  @IsArray() @ArrayMaxSize(4) @IsString({ each: true }) @MaxLength(2_800_000, { each: true }) photos: string[];
}

class UploadStartDto {
  // The size limit is checked in the service, so a too-large video gets the friendly message.
  @IsInt() @Min(1) size!: number;
}

class UploadChunkDto {
  /** One piece of the video, base64 encoded (1.5 MB before encoding). */
  @IsString() @MaxLength(2_200_000) data!: string;
}

class UploadFinishDto {
  @IsArray() @ArrayMaxSize(4) @IsString({ each: true }) @MaxLength(2_800_000, { each: true }) photos!: string[];
}

class ImportCommitDto {
  @IsArray() @ArrayMaxSize(300) items: Record<string, unknown>[];
}

class UpdateBusinessListingDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsIn(["active", "paused", "draft"]) status?: "active" | "paused" | "draft";
  @IsOptional() @IsObject() fields?: Record<string, unknown>;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) mediaIds?: string[];
}

class PublicRequirementsQueryDto {
  @IsOptional() @IsIn(SECTORS) sector?: Sector;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
  @IsOptional() @IsString() @MaxLength(120) city?: string;
}

class RequirementSectorFieldsQueryDto {
  @IsIn(SECTORS) sector: Sector;
}

class UnderstandDto {
  @IsString() @MaxLength(600) text: string;
}
class RespondDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
class CreateBusinessRequirementDto {
  @IsOptional() @IsIn(SECTORS) sector?: Sector;
  @IsOptional() @IsIn(INDUSTRY_IDS) industryId?: string;
  @IsOptional() @IsString() @MaxLength(160) need?: string;
  @IsOptional() @IsString() @MaxLength(80) speciality?: string;
  @IsOptional() @IsString() @MaxLength(160) area?: string;
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsObject() fields?: Record<string, unknown>;
  @IsOptional() @IsIn(EXPIRY_CHOICES) openDays?: number;
  @IsOptional() @IsString() @MaxLength(120) city?: string;
  @IsOptional() @IsInt() @Min(0) minBudgetInr?: number;
  @IsOptional() @IsInt() @Min(0) maxBudgetInr?: number;
  @IsOptional() @IsString() @MaxLength(32) timeline?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

class UpdateBusinessRequirementDto {
  @IsOptional() @IsBoolean() renew?: boolean;
  @IsOptional() @IsIn(EXPIRY_CHOICES) openDays?: number;
  @IsOptional() @IsObject() fields?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(120) city?: string;
  @IsOptional() @IsInt() @Min(0) minBudgetInr?: number;
  @IsOptional() @IsInt() @Min(0) maxBudgetInr?: number;
  @IsOptional() @IsString() @MaxLength(32) timeline?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsIn(["active", "closed"]) status?: "active" | "closed";
}

/**
 * Universal Multi-Industry Support: business profiles and draft marketing
 * plans for anything other than real estate. The dedicated /v1/campaigns
 * flow (listings, BHK, locality) is untouched by any of this.
 */
@ApiTags("business")
class BrochureDto {
  @IsOptional() @IsString() @MaxLength(200) headline?: string;
  @IsOptional() @IsString() @MaxLength(300) tagline?: string;
  @IsOptional() @IsString() @MaxLength(2000) about?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) highlights?: string[];
  @IsOptional() @IsString() @MaxLength(800) vision?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) approach?: { title: string; text: string }[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) capabilities?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) offerings?: { title: string; text: string; listingId?: string }[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) whyUs?: { title: string; text: string }[];
  @IsOptional() @IsObject() cta?: { title: string; text: string };
  @IsOptional() @IsIn(["brand", "midnight", "light"]) theme?: string;
  @IsOptional() @IsBoolean() published?: boolean;
}

@Controller("v1/business")
export class BusinessController {
  constructor(
    private readonly svc: BusinessService, private readonly campaigns: GenericCampaignsService,
    private readonly listings: BusinessListingsService, private readonly requirements: BusinessRequirementsService, private readonly bulk: BusinessListingBulkService,
  ) {}

  @Get("industries") @ApiOperation({ summary: "The universal industry taxonomy, grouped by sector" })
  industries() { return this.svc.industries(); }

  @Public() @Get("public-listings") @ApiOperation({ summary: "Every active listing, from every business, across every account - filterable by sector, like real estate search" })
  publicListings(@Query() dto: PublicListingsQueryDto) { return this.listings.publicList(dto); }

  @Public() @Get("public-listings/:listingId") @ApiOperation({ summary: "One live business listing's own public page: photos, labelled fields and the business behind it" })
  publicListing(@CurrentUser() user: AuthUser | undefined, @Param("listingId") listingId: string) { return this.listings.publicGet(listingId, user?.id); }

  @Public() @Post("public-listings/:listingId/view") @ApiOperation({ summary: "Count an opening of a live business listing's page" })
  publicListingView(@CurrentUser() user: AuthUser | undefined, @Param("listingId") listingId: string) { return this.listings.recordView(listingId, user?.id); }

  @Public() @Get("public") @ApiOperation({ summary: "Browse by business rather than by listing: every business in a sector, newest first" })
  publicBusinesses(@Query() dto: PublicBusinessesQueryDto) { return this.svc.publicBySector(dto); }

  @Public() @Get("sector-fields") @ApiOperation({ summary: "Which filter chips make sense for one sector's listings (select fields + whether there's a price to range-filter)" })
  sectorFields(@Query() dto: SectorFieldsQueryDto) { return this.listings.filtersFor(dto.sector); }

  /* ----------------------------- buyer requirements ----------------------------- */

  @Public() @Get("requirements") @ApiOperation({ summary: "Buyer requirements for anything other than real estate, filterable by sector" })
  publicRequirements(@Query() dto: PublicRequirementsQueryDto) { return this.requirements.publicList(dto); }

  @Public() @Get("requirements/sector-fields") @ApiOperation({ summary: "Which structured fields a requirement in this sector uses" })
  requirementSectorFields(@Query() dto: RequirementSectorFieldsQueryDto) { return this.requirements.fieldsFor(dto.sector); }

  @Get("requirements/mine") @ApiOperation({ summary: "My own posted requirements" })
  myRequirements(@CurrentUser() user: AuthUser) { return this.requirements.mine(user.id); }

  @Get("requirements/for-me") @ApiOperation({ summary: "Open requirements my business was told about" })
  requirementsForMe(@CurrentUser() user: AuthUser) { return this.requirements.forMe(user.id); }

  @Public() @Get("requirements/fields") @ApiOperation({ summary: "What to ask for one type of business" })
  requirementFieldsForType(@Query("industryId") industryId: string) { return this.requirements.fieldsForIndustry(String(industryId ?? "")); }

  @Post("requirements/understand") @ApiOperation({ summary: "Read a need typed in plain words into a type of business, place and timing (saves nothing)" })
  understandRequirement(@CurrentUser() user: AuthUser, @Body() dto: UnderstandDto) { return this.requirements.understand(user.id, dto.text); }

  @Get("requirements/:id") @ApiOperation({ summary: "One requirement, for its poster and the businesses told about it" })
  getRequirement(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.requirements.get(user.id, id); }

  @Post("requirements/:id/respond") @ApiOperation({ summary: "\"I can help\": start a chat with whoever posted it" })
  respondRequirement(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: RespondDto) { return this.requirements.respond(user.id, id, dto.note ?? ""); }

  @Post("requirements") @ApiOperation({ summary: "Post a buyer requirement - tells businesses of that type nearby" })
  createRequirement(@CurrentUser() user: AuthUser, @Body() dto: CreateBusinessRequirementDto) { return this.requirements.create(user.id, dto); }

  @Patch("requirements/:id") @ApiOperation({ summary: "Edit, close or reopen one of my own requirements" })
  updateRequirement(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateBusinessRequirementDto) { return this.requirements.update(user.id, id, dto); }

  @Delete("requirements/:id") @ApiOperation({ summary: "Delete one of my own requirements, with its wall post" })
  deleteRequirement(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.requirements.remove(user.id, id); }

  @Post("describe") @ApiOperation({ summary: "Turn a free-text business description into a reviewable draft profile (saves nothing)" })
  describe(@CurrentUser() user: AuthUser, @Body() dto: DescribeDto) { return this.svc.draftFromDescription(user.id, dto.description); }

  @Post("photo-ideas") @ApiOperation({ summary: "Stock photo suggestions for a business's page, matched to its type by AI (saves nothing)" })
  photoIdeas(@CurrentUser() user: AuthUser, @Body() dto: PhotoIdeasDto) { return this.svc.photoIdeas(user.id, dto); }

  @Post("website-image") @ApiOperation({ summary: "One photo from the member's own website, as a JPEG (saves nothing)" })
  async websiteImage(@CurrentUser() user: AuthUser, @Body() dto: WebsiteImageDto, @Res() reply: FastifyReply) {
    assertSeller(user, "add website photos");
    const jpeg = await this.svc.websiteImage(user.id, dto.url, !!dto.thumb);
    return reply.header("content-type", "image/jpeg").header("cache-control", "no-store").send(jpeg);
  }

  @Get("ai-images/status") @ApiOperation({ summary: "Whether AI-made images are available, and how many this member has left today" })
  aiImagesStatus(@CurrentUser() user: AuthUser) { return this.svc.aiImagesStatus(user.id); }

  @Post("ai-images") @ApiOperation({ summary: "Make up to 3 AI images for a business page with Cloudflare Workers AI (saves nothing)" })
  aiImages(@CurrentUser() user: AuthUser, @Body() dto: AiImagesDto) { assertSeller(user, "make business images"); return this.svc.aiImages(user.id, dto); }

  @Post("ai-images/enhance") @ApiOperation({ summary: "Improve a member's own photo with AI (image-to-image, Cloudflare FLUX.2 klein 9B); saves nothing" })
  enhanceImage(@CurrentUser() user: AuthUser, @Body() dto: EnhanceImageDto) { assertSeller(user, "make business images"); return this.svc.enhanceImage(user.id, dto); }

  @Get("stock-photo/:photoId") @ApiOperation({ summary: "One suggested stock photo's image, so the browser can add it like any upload" })
  async stockPhoto(@Param("photoId") photoId: string, @Res() reply: FastifyReply) {
    const id = Number(photoId);
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException("Unknown photo.");
    try {
      const p = await stockPhotoBytes(id);
      return reply.header("content-type", p.type).header("cache-control", "private, max-age=3600").header("content-disposition", `inline; filename="${p.name}"`).send(p.body);
    } catch { throw new NotFoundException("That photo isn't available."); }
  }

  @Post() @ApiOperation({ summary: "Save a business profile" })
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateBusinessDto) {
    assertSeller(user, "create a business");
    const saved = await this.svc.create(user.id, dto);
    // Anyone still waiting for this kind of business nearby hears about it.
    void this.requirements.onBusinessSaved(saved.id).catch(() => null);
    return saved;
  }

  @Get()
  list(@CurrentUser() user: AuthUser) { return this.svc.list(user.id); }

  @Get(":id/brochure") @ApiOperation({ summary: "My business's brochure and landing page (null until created)" })
  brochure(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.getBrochure(user.id, id); }

  @Post(":id/brochure/generate") @ApiOperation({ summary: "Write or rewrite my business's brochure with AI, from its profile and live listings" })
  generateBrochure(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    assertSeller(user, "create a brochure"); return this.svc.generateBrochure(user.id, id);
  }

  @Patch(":id/brochure") @ApiOperation({ summary: "Edit, restyle or publish my business's brochure" })
  updateBrochure(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: BrochureDto) {
    assertSeller(user, "edit a brochure"); return this.svc.updateBrochure(user.id, id, dto);
  }

  @Public() @Get(":id") @ApiOperation({ summary: "A business's own public page - name, cover photo, description, products, markets. isOwner tells the frontend whether to show management tools." })
  get(@CurrentUser() user: AuthUser | undefined, @Param("id") id: string) { return this.svc.get(id, user?.id); }

  @Patch(":id") @ApiOperation({ summary: "Edit my business profile (only the fields sent)" })
  async update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateBusinessDto) {
    assertSeller(user, "edit a business");
    const saved = await this.svc.update(user.id, id, dto);
    void this.requirements.onBusinessSaved(id).catch(() => null);
    return saved;
  }

  @Post(":id/status") @ApiOperation({ summary: "Pause or reactivate my business - paused businesses leave public browsing" })
  setStatus(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: BusinessStatusDto) {
    assertSeller(user, "change a business's status"); return this.svc.setStatus(user.id, id, dto.status);
  }

  @Delete(":id") @ApiOperation({ summary: "Delete my business with its listings, jobs and leads" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.remove(user.id, id); }

  @Get(":id/summary") @ApiOperation({ summary: "My Business dashboard counts for one of my businesses" })
  summary(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.summary(user.id, id); }

  @Post(":id/enquiry") @ApiOperation({ summary: "Send an enquiry to a business - lands in that business's own lead board" })
  enquire(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: EnquiryDto) { return this.svc.enquire(user.id, id, dto); }

  @Get(":id/campaigns") @ApiOperation({ summary: "This business's draft marketing plans" })
  campaignsForBusiness(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.campaigns.list(user.id, id); }

  @Post("campaigns") @ApiOperation({ summary: "Draft a marketing plan for a business (objective + conversion event + budget). Not launched to any channel yet." })
  createCampaign(@CurrentUser() user: AuthUser, @Body() dto: CreateGenericCampaignDto) { assertSeller(user, "draft a marketing plan"); return this.campaigns.create(user.id, dto); }

  @Get("campaigns/:id")
  getCampaign(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.campaigns.get(user.id, id); }

  /* ----------------------------- business listings ----------------------------- */

  @Get(":id/listing-fields") @ApiOperation({ summary: "Which structured fields this business's listings use, derived from its industry" })
  listingFields(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.listings.fieldsFor(user.id, id); }

  @Get(":id/listings") @ApiOperation({ summary: "This business's listings (products/courses/services/etc.)" })
  listListings(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.listings.list(user.id, id); }

  @Post("listings") @ApiOperation({ summary: "Create a structured listing for a business - the field shape is fixed by the business's industry" })
  createListing(@CurrentUser() user: AuthUser, @Body() dto: CreateBusinessListingDto) { assertSeller(user, "create a listing"); return this.listings.create(user.id, dto); }

  @Post(":id/listings/import/preview") @ApiOperation({ summary: "Read a CSV, Excel or PDF catalogue and show the listings it would create (nothing is saved)" })
  previewImport(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ImportPreviewDto) { assertSeller(user, "import listings"); return this.bulk.preview(user.id, id, dto.kind, dto.data); }

  @Post(":id/listings/import/video") @ApiOperation({ summary: "Read a short video's speech and frames and show the listings it would create (nothing is saved)" })
  previewVideoImport(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ImportVideoDto) { assertSeller(user, "import listings"); return this.bulk.previewVideo(user.id, id, dto.data); }

  @Post(":id/listings/import/combined") @ApiOperation({ summary: "Read a video and/or photos together and show the listings they would create (nothing is saved)" })
  previewCombinedImport(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ImportCombinedDto) { assertSeller(user, "import listings"); return this.bulk.previewCombined(user.id, id, { video: dto.video, photos: dto.photos }); }

  @Post(":id/listings/import/upload/start") @ApiOperation({ summary: "Start sending a video in pieces" })
  startVideoUpload(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UploadStartDto) { assertSeller(user, "import listings"); return startUpload(user.id, id, dto.size); }

  @Post(":id/listings/import/upload/:uploadId/chunk/:index") @ApiOperation({ summary: "Send one piece of a video" })
  sendVideoChunk(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("uploadId") uploadId: string, @Param("index") index: string, @Body() dto: UploadChunkDto) {
    assertSeller(user, "import listings");
    return putChunk(user.id, id, uploadId, Number(index), Buffer.from(dto.data, "base64"));
  }

  @Post(":id/listings/import/upload/:uploadId/finish") @ApiOperation({ summary: "Join the pieces and read the video with any photos" })
  async finishVideoUpload(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("uploadId") uploadId: string, @Body() dto: UploadFinishDto) {
    assertSeller(user, "import listings");
    const videoBytes = await assembleUpload(user.id, id, uploadId);
    return this.bulk.previewCombined(user.id, id, { videoBytes, photos: dto.photos ?? [] });
  }

  @Post(":id/listings/import/commit") @ApiOperation({ summary: "Save the reviewed import rows as draft listings" })
  commitImport(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ImportCommitDto) { assertSeller(user, "import listings"); return this.bulk.commit(user.id, id, dto.items); }

  @Get("listings/:listingId")
  getListing(@CurrentUser() user: AuthUser, @Param("listingId") listingId: string) { return this.listings.get(user.id, listingId); }

  @Patch("listings/:listingId")
  updateListing(@CurrentUser() user: AuthUser, @Param("listingId") listingId: string, @Body() dto: UpdateBusinessListingDto) {
    return this.listings.update(user.id, listingId, dto);
  }

  @Delete("listings/:listingId")
  removeListing(@CurrentUser() user: AuthUser, @Param("listingId") listingId: string) { return this.listings.remove(user.id, listingId); }
}
