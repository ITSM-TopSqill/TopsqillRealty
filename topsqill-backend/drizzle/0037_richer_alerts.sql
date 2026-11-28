-- Richer alerts (Module 12 extension): configurable per-watch check frequency.

alter table competitor_watches add column if not exists check_interval_hours integer not null default 6;
