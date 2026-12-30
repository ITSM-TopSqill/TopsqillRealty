-- Each business keeps its own competitor list.
alter table competitors add column if not exists business_id varchar(36);
-- Existing competitors were all entered for property marketing: give them to the owner's real estate business, else their first business.
update competitors c set business_id = (
  select b.id from businesses b where b.owner_id = c.owner_id
  order by (b.industry_id like 'real_estate%') desc, b.created_at limit 1
) where c.business_id is null;
