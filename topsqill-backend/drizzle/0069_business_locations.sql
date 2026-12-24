-- Every place a business operates from: [{label, address, city, lat, lng}]. The first is the main one,
-- and is also kept in the city and address columns.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS locations jsonb NOT NULL DEFAULT '[]'::jsonb;
