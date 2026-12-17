-- A member's video put on Topsqill's YouTube channel for YouTube ads: uploaded once, reused by every campaign.
alter table media add column if not exists youtube_video_id varchar(20);
