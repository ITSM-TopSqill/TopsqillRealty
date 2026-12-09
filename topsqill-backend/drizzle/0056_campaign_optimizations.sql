-- Every change Topsqill's autopilot makes to a running campaign (widening reach, putting back a budget
-- changed on Meta, raising a cost cap), with the reason, so members see exactly what happened. Add-only.
create table if not exists campaign_optimizations (
  id varchar(36) primary key,
  campaign_id varchar(36) not null,
  kind varchar(30) not null,
  note varchar(500) not null,
  detail jsonb,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists campaign_optimizations_campaign_idx on campaign_optimizations (campaign_id, created_at desc);
