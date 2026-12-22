-- Removes everything cloud/schema.sql added (and the numbers in it).
begin;
drop function public.zincusage_push(text, jsonb);
drop function public.zincusage_disconnect();
drop function public.zincusage_connect(text);
drop table public.zincusage_state;
commit;
