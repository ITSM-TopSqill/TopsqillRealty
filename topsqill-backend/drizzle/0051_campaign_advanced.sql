-- Ads Manager style settings per campaign (objective, audience, placements, bidding).
-- Null = the defaults every campaign has launched with so far. Add-only.
alter table campaigns add column if not exists advanced jsonb;
