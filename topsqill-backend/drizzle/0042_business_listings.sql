-- Universal Multi-Industry Support, dynamic listing: give a non-real-estate business its own
-- structured "listing" (a specific product, course, service or vehicle), analogous to a real
-- estate listing, with fields that depend on the business's industry.
create table if not exists business_listings (
  id varchar(36) primary key,
  business_id varchar(36) not null,
  owner_id varchar(36) not null,
  name varchar(160) not null,
  field_group varchar(20) not null,
  fields jsonb not null default '{}'::jsonb,
  description text,
  status varchar(12) not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_listings_business_idx on business_listings (business_id, created_at desc);

alter table generic_campaigns add column if not exists business_listing_id varchar(36);
alter table market_gap_analyses add column if not exists business_listing_id varchar(36);
alter table competitive_strategies add column if not exists business_listing_id varchar(36);
