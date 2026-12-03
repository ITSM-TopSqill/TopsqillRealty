-- Richer business profiles: a photo/video/brochure gallery (replacing the single cover photo),
-- the business's own location, and a few displayed-as-is trust signals.
alter table businesses add column if not exists media_ids jsonb not null default '[]'::jsonb;
alter table businesses add column if not exists city varchar(120);
alter table businesses add column if not exists address varchar(300);
alter table businesses add column if not exists website varchar(300);
alter table businesses add column if not exists registration_no varchar(80);
alter table businesses add column if not exists founded_year integer;
alter table businesses add column if not exists social_links jsonb not null default '[]'::jsonb;

-- cover_media_id is superseded by media_ids (its first entry is now the cover); never populated in
-- production (the table was emptied before this went out), so dropping it is safe.
alter table businesses drop column if exists cover_media_id;
