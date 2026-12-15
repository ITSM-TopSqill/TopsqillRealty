-- Which ad platform (meta, google, youtube, linkedin) brought a lead, so AI optimisation can compare
-- the cost of a qualified lead on each platform of a multi-platform campaign.
alter table leads add column if not exists ad_platform varchar(12);
