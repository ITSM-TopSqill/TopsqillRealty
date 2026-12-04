-- Real estate becomes one business sector like any other. Property listings, projects and ad
-- campaigns now belong to a business, the same way business listings, jobs and leads already do.
-- Only adds columns and creates/assigns rows: nothing is deleted or duplicated.

alter table listings add column if not exists business_id varchar(36);
alter table projects add column if not exists business_id varchar(36);
alter table campaigns add column if not exists business_id varchar(36);
alter table campaigns add column if not exists business_listing_id varchar(36);
create index if not exists listings_business_idx on listings (business_id, status, created_at desc);
create index if not exists projects_business_idx on projects (business_id, created_at desc);
create index if not exists campaigns_business_idx on campaigns (business_id, created_at desc);

-- Every member who already has real estate work (property listings, projects, campaigns, or the
-- unattached leads and jobs that made up the old "Real estate" group) gets one real estate business,
-- unless they already have one. Builders become developers, dealers agencies, anyone else an owner.
insert into businesses (id, owner_id, name, industry_id, city)
select gen_random_uuid()::text, u.id,
       left(case when coalesce(nullif(trim(u.name), ''), 'New member') = 'New member' then 'My Real Estate' else trim(u.name) || ' Real Estate' end, 160),
       case u.type when 'builder' then 'real_estate_developer' when 'dealer' then 'real_estate_agency' else 'real_estate_owner' end,
       u.city
from users u
where not exists (select 1 from businesses b where b.owner_id = u.id and b.industry_id like 'real\_estate\_%')
  and (
       exists (select 1 from listings x where x.owner_id = u.id and x.business_id is null)
    or exists (select 1 from projects x where x.owner_id = u.id and x.business_id is null)
    or exists (select 1 from campaigns x where x.owner_id = u.id and x.business_id is null)
    or exists (select 1 from leads x where x.owner_id = u.id and x.business_id is null)
    or exists (select 1 from jobs x where x.owner_id = u.id and x.business_id is null)
  );

-- Attach each member's unattached real estate items to their (oldest) real estate business.
with re as (
  select distinct on (owner_id) owner_id, id from businesses
  where industry_id like 'real\_estate\_%' order by owner_id, created_at
)
update listings x set business_id = re.id from re where x.owner_id = re.owner_id and x.business_id is null;

with re as (
  select distinct on (owner_id) owner_id, id from businesses
  where industry_id like 'real\_estate\_%' order by owner_id, created_at
)
update projects x set business_id = re.id from re where x.owner_id = re.owner_id and x.business_id is null;

with re as (
  select distinct on (owner_id) owner_id, id from businesses
  where industry_id like 'real\_estate\_%' order by owner_id, created_at
)
update campaigns x set business_id = re.id from re where x.owner_id = re.owner_id and x.business_id is null;

with re as (
  select distinct on (owner_id) owner_id, id from businesses
  where industry_id like 'real\_estate\_%' order by owner_id, created_at
)
update leads x set business_id = re.id from re where x.owner_id = re.owner_id and x.business_id is null;

with re as (
  select distinct on (owner_id) owner_id, id from businesses
  where industry_id like 'real\_estate\_%' order by owner_id, created_at
)
update jobs x set business_id = re.id from re where x.owner_id = re.owner_id and x.business_id is null;
