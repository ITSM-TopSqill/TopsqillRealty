-- The AI's check of a photo/video for use in ads: score, verdict, reason, what it shows, issues.
alter table media add column if not exists ad_review jsonb;
alter table media add column if not exists ad_reviewed_at timestamptz;
