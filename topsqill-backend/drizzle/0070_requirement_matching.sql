-- What kind of business a requirement needs, where, and who was told about it.
-- Health and finance requirements are private: only the poster and the businesses told see them.
ALTER TABLE business_requirements
  ADD COLUMN IF NOT EXISTS industry_id varchar(60),
  ADD COLUMN IF NOT EXISTS speciality varchar(80),
  ADD COLUMN IF NOT EXISTS area varchar(160),
  ADD COLUMN IF NOT EXISTS lat double precision,
  ADD COLUMN IF NOT EXISTS lng double precision,
  ADD COLUMN IF NOT EXISTS private boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notified_user_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
