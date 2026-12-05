-- Audiences a member builds from their own leads (customer lists, hashed before they leave Topsqill)
-- and lookalikes of them, created on Topsqill's Meta ad account and used only in that member's
-- campaigns. Add-only.
create table if not exists ad_audiences (
  id varchar(36) primary key,
  owner_id varchar(36) not null,
  business_id varchar(36),
  name varchar(120) not null,
  kind varchar(16) not null,                 -- customer_list | lookalike
  source jsonb not null default '{}'::jsonb, -- which leads (customer_list) or { originId, ratio } (lookalike)
  meta_audience_id varchar(40),
  status varchar(16) not null default 'processing',   -- processing | ready | failed
  people integer not null default 0,         -- how many contacts were sent (customer_list)
  error varchar(300),
  consent_at timestamptz,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ad_audiences_owner_idx on ad_audiences (owner_id, created_at desc);
