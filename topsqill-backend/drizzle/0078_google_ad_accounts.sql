-- One Google Ads account per advertiser (a business, or a member without one), under Topsqill's Google Ads manager account.
-- Google Search and YouTube ads share it. A row with no advertiser is a spare, handed to the next business that needs one.
create table if not exists google_ad_accounts (
  id varchar(36) primary key,
  customer_id varchar(20) unique,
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
