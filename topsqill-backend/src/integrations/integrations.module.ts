import { Module } from "@nestjs/common";
import { WhatsAppService } from "./whatsapp.service";
import { SecretsService } from "./secrets.service";
import { IntegrationsController } from "./integrations.controller";
import { LeadsModule } from "../leads/leads.module";
import { MediaModule } from "../media/media.module";
import { BusinessModule } from "../business/business.module";
import { MediaInboxService } from "./media-inbox.service";
import { WhatsAppInboxService } from "./whatsapp-inbox.service";
import { WhatsAppInboxController } from "./whatsapp-inbox.controller";
import { InstagramService } from "./instagram.service";
import { FacebookService } from "./facebook.service";
import { YouTubeService } from "./youtube.service";
import { SocialPostService } from "./social-post.service";
import { ProviderRegistryService } from "./provider-registry.service";

@Module({
  imports: [LeadsModule, MediaModule, BusinessModule],
  providers: [WhatsAppService, SecretsService, WhatsAppInboxService, MediaInboxService, InstagramService, FacebookService, YouTubeService, SocialPostService, ProviderRegistryService],
  controllers: [IntegrationsController, WhatsAppInboxController],
  exports: [WhatsAppService, SecretsService, ProviderRegistryService],
})
export class IntegrationsModule {}
