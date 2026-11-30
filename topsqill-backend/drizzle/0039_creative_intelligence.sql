-- Competitive Creative Intelligence (Module 8).

create table if not exists creative_intelligence_analyses (
  id varchar(36) primary key,
  owner_id varchar(36) not null,
  campaign_ids jsonb not null default '[]'::jsonb,
  competitor_ids jsonb not null default '[]'::jsonb,
  findings jsonb not null,
  decisions jsonb not null default '{}'::jsonb,
  source varchar(10) not null default 'claude',
  created_at timestamptz not null default now()
);
create index if not exists creative_intelligence_analyses_owner_idx on creative_intelligence_analyses (owner_id, created_at desc);
