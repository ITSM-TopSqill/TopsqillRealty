-- A lead source (portal, website, tool) belongs to one business: its leads land on that business's board.
alter table lead_sources add column if not exists business_id varchar(36);
create index if not exists lead_sources_business_idx on lead_sources (owner_id, business_id);
