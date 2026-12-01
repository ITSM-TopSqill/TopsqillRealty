import { Module } from "@nestjs/common";
import { MediaModule } from "../media/media.module";
import { BusinessService } from "./business.service";
import { GenericCampaignsService } from "./generic-campaigns.service";
import { BusinessListingsService } from "./business-listings.service";
import { BusinessController } from "./business.controller";

@Module({
  imports: [MediaModule],
  providers: [BusinessService, GenericCampaignsService, BusinessListingsService],
  controllers: [BusinessController],
  exports: [BusinessService, GenericCampaignsService, BusinessListingsService],
})
export class BusinessModule {}
