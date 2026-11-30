import { Module } from "@nestjs/common";
import { BusinessModule } from "../business/business.module";
import { CompetitiveIntelligenceService } from "./competitive-intelligence.service";
import { CompetitorDiscoveryService } from "./competitor-discovery.service";
import { CompetitorCreativeAnalysisService } from "./competitor-creative-analysis.service";
import { MarketGapAnalysisService } from "./market-gap.service";
import { CompetitiveStrategyService } from "./competitive-strategy.service";
import { CreativeOpportunityService } from "./creative-opportunity.service";
import { AudienceStrategyService } from "./audience-strategy.service";
import { LandingPageIntelligenceService } from "./landing-page-intelligence.service";
import { AutonomousGrowthService } from "./autonomous-growth.service";
import { EvidenceAuditService } from "./evidence-audit.service";
import { CompetitiveIntelligenceController } from "./competitive-intelligence.controller";

const PROVIDERS = [
  CompetitiveIntelligenceService, CompetitorDiscoveryService, CompetitorCreativeAnalysisService,
  MarketGapAnalysisService, CompetitiveStrategyService, CreativeOpportunityService, AudienceStrategyService,
  LandingPageIntelligenceService, AutonomousGrowthService, EvidenceAuditService,
];

@Module({
  imports: [BusinessModule],
  providers: PROVIDERS,
  controllers: [CompetitiveIntelligenceController],
  exports: PROVIDERS,
})
export class CompetitiveIntelligenceModule {}
