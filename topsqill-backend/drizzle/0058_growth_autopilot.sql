-- Autopilot: one switch per business that researches rivals, picks the best strategy, writes the
-- ads, launches within a monthly limit, optimises, ends losers and reports weekly. Add-only.
alter table businesses add column if not exists autopilot_enabled boolean not null default false;
alter table businesses add column if not exists autopilot_monthly_inr integer not null default 10000;
alter table businesses add column if not exists autopilot_days integer not null default 21;
alter table businesses add column if not exists autopilot_report_at timestamptz;
alter table businesses add column if not exists autopilot_checked_at timestamptz;
alter table campaigns add column if not exists autopilot boolean not null default false;
alter table campaigns add column if not exists autopilot_source jsonb;
create table if not exists autopilot_log (
  id varchar(36) primary key,
  business_id varchar(36) not null,
  campaign_id varchar(36),
  kind varchar(32) not null,
  note varchar(600) not null,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists autopilot_log_business_idx on autopilot_log (business_id, created_at desc);
