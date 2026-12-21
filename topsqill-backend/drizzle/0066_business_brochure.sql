-- A business's brochure and landing page: AI-written copy from its profile and listings, editable,
-- shown on its public page once the owner publishes it.
alter table businesses add column if not exists brochure jsonb;
