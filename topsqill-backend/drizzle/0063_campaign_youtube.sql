-- The YouTube video a campaign's YouTube ads play (Google Ads Demand Gen needs a video that's on YouTube).
alter table campaigns add column if not exists youtube_video_id varchar(16);
