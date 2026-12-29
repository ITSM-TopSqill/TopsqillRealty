-- Posting to the member's own Facebook Page and Instagram: on only after they separately allow it.
alter table instagram_accounts add column if not exists can_post boolean not null default false;
alter table facebook_accounts add column if not exists can_post boolean not null default false;
