import { Module } from "@nestjs/common";
import { MediaModule } from "../media/media.module";
import { LeadsModule } from "../leads/leads.module";
import { BusinessService } from "./business.service";
import { GenericCampaignsService } from "./generic-campaigns.service";
import { BusinessListingsService } from "./business-listings.service";
import { BusinessRequirementsService } from "./business-requirements.service";
import { BusinessListingBulkService } from "./listing-bulk.service";
import { AiModule } from "../ai/ai.module";
import { BusinessController } from "./business.controller";

@Module({
  imports: [MediaModule, LeadsModule, AiModule],
  providers: [BusinessService, GenericCampaignsService, BusinessListingsService, BusinessRequirementsService, BusinessListingBulkService],
  controllers: [BusinessController],
  exports: [BusinessService, GenericCampaignsService, BusinessListingsService, BusinessRequirementsService],
})
export class BusinessModule {}
