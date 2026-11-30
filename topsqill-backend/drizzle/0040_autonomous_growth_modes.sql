-- Autonomous Growth Strategist operating modes (Module 13 extension).

alter table businesses add column if not exists autonomous_growth_mode varchar(20) not null default 'recommendations';
