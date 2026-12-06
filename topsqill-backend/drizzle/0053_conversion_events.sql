-- Lead-stage events sent back to Meta (Conversions API, "Conversion Leads"): when a lead that came
-- from a Facebook/Instagram lead form moves through the CRM, Meta learns which people become real
-- buyers. One row per lead per stage; the worker sends pending rows. Add-only.
create table if not exists conversion_events (
  id varchar(36) primary key,
  lead_id varchar(36) not null,
  owner_id varchar(36) not null,
  campaign_id varchar(36),
  stage varchar(20) not null,
  event_name varchar(40) not null,
  meta_lead_id varchar(24) not null,
  event_time timestamptz not null default now(),
  status varchar(12) not null default 'pending',   -- pending | sent | failed | skipped
  attempts smallint not null default 0,
  error varchar(300),
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists conversion_events_lead_stage_uq on conversion_events (lead_id, stage);
create index if not exists conversion_events_pending_idx on conversion_events (status, created_at) where status = 'pending';
