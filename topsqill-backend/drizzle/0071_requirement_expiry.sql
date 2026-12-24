-- Requirements close themselves after a while. Ones already posted get 60 days from now.
ALTER TABLE business_requirements ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now() + interval '60 days');
ALTER TABLE requirements ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now() + interval '90 days');

-- "business_requirement" is longer than this column allowed, so those alerts were never saved.
ALTER TABLE notifications ALTER COLUMN target_type TYPE varchar(32);
