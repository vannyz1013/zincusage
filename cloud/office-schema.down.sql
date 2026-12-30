-- Removes everything office-schema.sql added (and the snapshots in it). The records on the PC are not affected.
begin;
set local lock_timeout = '5s';
drop function public.zincoffice_push(text, jsonb);
drop table public.zincoffice_state;
commit;
