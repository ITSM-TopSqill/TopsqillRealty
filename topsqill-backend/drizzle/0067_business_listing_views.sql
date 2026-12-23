-- How often each business listing's public page was opened (shown to its owner as "Listing views").
alter table business_listings add column if not exists view_count integer not null default 0;
