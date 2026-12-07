-- Campaigns launched before the goal decided the Meta objective all ran as lead-form (enquiry) ads.
-- Record that, so their summary and results show what actually ran rather than what their goal now implies.
-- New launches store the objective they used themselves. Safe to run again.
update campaigns
   set advanced = coalesce(advanced, '{}'::jsonb) || '{"objective":"leads"}'::jsonb
 where launched_at is not null
   and launched_at < '2026-12-07 07:05:00+00'
   and (advanced is null or advanced->>'objective' is null);
