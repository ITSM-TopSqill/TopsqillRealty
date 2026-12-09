-- Hand-logged rival entries left with no ads (e.g. from testing) are removed; new ones go when their last ad is.
delete from competitor_watches w where w.manual and not exists (select 1 from competitor_watch_ads a where a.watch_id = w.id);
-- Refresh every campaign's audience splits at the next sync, so the hour-of-day split (now asked for over
-- the last 89 days) appears without waiting out the 6-hour pause.
update campaign_deliveries set breakdowns_synced_at = null where status in ('live', 'paused');
