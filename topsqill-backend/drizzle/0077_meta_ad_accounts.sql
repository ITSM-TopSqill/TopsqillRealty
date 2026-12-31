-- One Meta ad account per advertiser (a business, or a member without one), inside Topsqill's Meta business.
-- A row with no advertiser is a spare: set up in advance, handed to the next business that needs one.
create table if not exists meta_ad_accounts (
  id varchar(36) primary key,
  ad_account_id varchar(40) unique,
  advertiser_id varchar(36) unique,
  owner_id varchar(36),
  name varchar(120) not null default '',
  status varchar(16) not null default 'creating',
  error varchar(300),
  billing varchar(12) not null default 'unknown',
  billing_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- The advertiser's own Facebook Page, once its admin lets Topsqill advertise for it.
create table if not exists meta_ad_pages (
  advertiser_id varchar(36) primary key,
  owner_id varchar(36) not null,
  page_id varchar(40) not null,
  page_name varchar(120),
  status varchar(16) not null default 'requested',
  error varchar(300),
  requested_at timestamptz not null default now(),
  checked_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists meta_ad_pages_page_idx on meta_ad_pages (page_id);
-- Which account and Page each delivery really used (null = Topsqill's own, as for everything before this).
alter table campaign_deliveries add column if not exists meta_ad_account_id varchar(40);
alter table campaign_deliveries add column if not exists meta_page_id varchar(40);
alter table ad_audiences add column if not exists ad_account_id varchar(40);
-- Every Page the member manages (id and name), so each business can pick its own.
alter table facebook_accounts add column if not exists pages jsonb not null default '[]'::jsonb;
