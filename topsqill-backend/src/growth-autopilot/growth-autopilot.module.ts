import { Module } from "@nestjs/common";
import { AdsModule } from "../ads/ads.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { CompetitiveIntelligenceModule } from "../competitive-intelligence/competitive-intelligence.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { GrowthAutopilotService } from "./growth-autopilot.service";
import { GrowthAutopilotController } from "./growth-autopilot.controller";

/** Autopilot: research → strategy → ads → launch → optimise → end losers → report, per business. */
@Module({
  imports: [AdsModule, CampaignsModule, CompetitiveIntelligenceModule, NotificationsModule],
  providers: [GrowthAutopilotService],
  controllers: [GrowthAutopilotController],
  exports: [GrowthAutopilotService],
})
export class GrowthAutopilotModule {}
