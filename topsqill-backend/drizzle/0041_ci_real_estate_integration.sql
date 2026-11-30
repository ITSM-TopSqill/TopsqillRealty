-- Bring Competitive Growth Intelligence to real estate: let market-gap analyses and
-- competitive strategies ground themselves in a real listing instead of a generic
-- business profile, and let a real campaign trace back to the approved creative
-- concept it was created from.
alter table market_gap_analyses add column if not exists listing_id varchar(36);
alter table competitive_strategies add column if not exists listing_id varchar(36);
alter table campaigns add column if not exists source_concept_batch_id varchar(36);
alter table campaigns add column if not exists source_concept_id varchar(40);
