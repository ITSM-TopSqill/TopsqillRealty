-- Deleting a lead didn't lower its campaign's lead counts, so some campaigns still count deleted leads.
-- Recount every campaign from the leads that exist. Safe to run again.
update campaigns c
   set leads_count = x.n, qualified_count = x.q
  from (select c2.id,
               (select count(*) from leads l where l.campaign_id = c2.id)::int as n,
               (select count(*) filter (where l.qualified) from leads l where l.campaign_id = c2.id)::int as q
          from campaigns c2) x
 where x.id = c.id and (c.leads_count <> x.n or c.qualified_count <> x.q);
