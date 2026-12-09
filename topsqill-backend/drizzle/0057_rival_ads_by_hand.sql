-- Rival ads logged by hand (Meta's Ad Library doesn't list ordinary Indian ads). A hand-kept watch
-- is never re-searched by the worker; its sightings feed the same "rivals started new ads" advice.
alter table competitor_watches add column if not exists manual boolean not null default false;
alter table competitor_watch_ads add column if not exists body varchar(600);
alter table competitor_watch_ads add column if not exists offer varchar(200);
