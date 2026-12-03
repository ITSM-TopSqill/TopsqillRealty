-- Buyer requirements for anything other than real estate - the generic-business analogue of
-- `requirements`, posted against a sector rather than a specific business.
alter type post_kind add value if not exists 'business_requirement';

create table if not exists business_requirements (
  id varchar(36) primary key,
  user_id varchar(36) not null,
  sector varchar(30) not null,
  field_group varchar(20) not null,
  fields jsonb not null default '{}'::jsonb,
  city varchar(120),
  min_budget_inr bigint,
  max_budget_inr bigint,
  timeline varchar(32),
  note text,
  status varchar(12) not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_requirements_sector_idx on business_requirements (sector, created_at desc) where status = 'active';
create index if not exists business_requirements_user_idx on business_requirements (user_id, created_at desc);
