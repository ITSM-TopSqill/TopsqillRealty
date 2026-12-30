-- Members' account access keys on servers without Google Secret Manager: encrypted, never in plain text.
create table if not exists app_secrets (
  name text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
