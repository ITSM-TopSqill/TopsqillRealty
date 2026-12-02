-- A business now has its own public page - give it a logo/cover photo, same media pipeline
-- every listing already uses.
alter table businesses add column if not exists cover_media_id varchar(36);
