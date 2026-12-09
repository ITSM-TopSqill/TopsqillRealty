import { Module } from "@nestjs/common";
import { AdsService } from "./ads.service";
import { AudiencesService } from "./audiences.service";
import { AudiencesController } from "./audiences.controller";
import { WalletController, CampaignAdsController, AdsWebhooksController, AdsAdminController } from "./ads.controller";
import { LeadsModule } from "../leads/leads.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { IntegrationsModule } from "../integrations/integrations.module";

/** Managed ads on Topsqill's Meta and Google accounts, paid from members' wallets. */
@Module({
  imports: [LeadsModule, NotificationsModule, IntegrationsModule],
  providers: [AdsService, AudiencesService],
  controllers: [AudiencesController, WalletController, CampaignAdsController, AdsWebhooksController, AdsAdminController],
  exports: [AdsService],
})
export class AdsModule {}
