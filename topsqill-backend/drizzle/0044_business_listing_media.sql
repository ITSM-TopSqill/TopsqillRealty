-- Business listings can now carry real uploaded photos/videos, same media pipeline real
-- estate listings already use (the first id is the cover).
alter table business_listings add column if not exists media_ids jsonb not null default '[]'::jsonb;
