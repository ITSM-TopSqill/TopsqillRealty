-- A marketing plan that was run as a real campaign remembers which one.
alter table generic_campaigns add column if not exists campaign_id varchar(36);
