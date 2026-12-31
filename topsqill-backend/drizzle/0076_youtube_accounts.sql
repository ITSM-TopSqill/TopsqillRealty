-- A member's own YouTube channel, for posting their videos to it. The sign-in key is kept encrypted in app_secrets.
create table if not exists youtube_accounts (
  owner_id varchar(36) primary key,
  channel_id varchar(40) not null,
  channel_name varchar(120),
  secret_ref text not null,
  can_post boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
