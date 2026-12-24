-- What a seller does: picked at sign-up, editable from the profile.
ALTER TABLE users ADD COLUMN IF NOT EXISTS business_sector varchar(32);
ALTER TABLE users ADD COLUMN IF NOT EXISTS business_type varchar(80);
