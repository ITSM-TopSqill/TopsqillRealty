-- Autonomous Growth Strategist (Module 13).

alter table businesses add column if not exists autonomous_growth_enabled boolean not null default false;
alter table businesses add column if not exists autonomous_growth_interval_days integer not null default 7;
alter table businesses add column if not exists autonomous_growth_last_run_at timestamptz;

create table if not exists autonomous_growth_runs (
  id varchar(36) primary key,
  owner_id varchar(36) not null,
  business_id varchar(36) not null,
  status varchar(12) not null,
  reason text,
  market_gap_analysis_id varchar(36),
  competitive_strategy_id varchar(36),
  audience_strategy_id varchar(36),
  opportunity_count integer not null default 0,
  strategy_count integer not null default 0,
  segment_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists autonomous_growth_runs_owner_idx on autonomous_growth_runs (owner_id, created_at desc);
create index if not exists autonomous_growth_runs_business_idx on autonomous_growth_runs (business_id, created_at desc);
