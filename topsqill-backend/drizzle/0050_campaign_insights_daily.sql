-- Ads measurement: each live campaign's results per day and per audience slice, synced from
-- Meta and Google alongside the existing all-time totals. Only adds tables and one column.

create table if not exists campaign_insights_daily (
  id varchar(36) primary key,
  campaign_id varchar(36) not null,
  delivery_id varchar(36) not null,
  platform varchar(16) not null,
  day date not null,
  spend_paise bigint not null default 0,
  impressions bigint not null default 0,
  reach bigint,
  clicks bigint not null default 0,
  leads integer not null default 0,
  synced_at timestamptz not null default now()
);
create unique index if not exists campaign_insights_daily_uq on campaign_insights_daily (delivery_id, day);
create index if not exists campaign_insights_daily_campaign_idx on campaign_insights_daily (campaign_id, day);

-- Lifetime results split by one dimension at a time: age, gender, placement, region (Meta) or device (Google).
create table if not exists campaign_insight_breakdowns (
  id varchar(36) primary key,
  campaign_id varchar(36) not null,
  delivery_id varchar(36) not null,
  platform varchar(16) not null,
  dimension varchar(16) not null,
  value varchar(120) not null,
  spend_paise bigint not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  leads integer not null default 0,
  synced_at timestamptz not null default now()
);
create unique index if not exists campaign_insight_breakdowns_uq on campaign_insight_breakdowns (delivery_id, dimension, value);
create index if not exists campaign_insight_breakdowns_campaign_idx on campaign_insight_breakdowns (campaign_id, dimension);

alter table campaign_deliveries add column if not exists breakdowns_synced_at timestamptz;
