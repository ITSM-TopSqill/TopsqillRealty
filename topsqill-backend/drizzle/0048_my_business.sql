-- My Business: leads and jobs can belong to a specific business, and a business can be paused.
-- Every existing lead/job keeps business_id NULL, which is the owner's "Real estate" group -
-- nothing is backfilled, moved or duplicated.
alter table leads add column if not exists business_id varchar(36);
alter table leads add column if not exists business_listing_id varchar(36);
create index if not exists leads_business_idx on leads (owner_id, business_id, stage, created_at desc);

alter table businesses add column if not exists status varchar(12) not null default 'active';

alter table jobs add column if not exists business_id varchar(36);
alter type job_status add value if not exists 'paused';
