-- Removes everything office-schema.sql made, and nothing else.
begin;
drop function if exists public.zincoffice_push(text, jsonb), public.zincoffice_connect(text), public.zincoffice_disconnect();
drop table if exists public.zincoffice_state;
commit;
