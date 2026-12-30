-- Zinc Office on the phone page: one row per person, the last snapshot their PC sent. Read-only for the page.
-- Run once in the Supabase SQL Editor, after schema.sql. All or nothing. Undo: office-schema.down.sql.
--   Adds one table, one policy and one function. Changes no ZincUsage or ZincLog object.
--   The PC uses the key it already has for its usage numbers; that key is only looked up, never copied here.
begin;
set local lock_timeout = '5s'; -- the link to auth.users needs a short lock; give up instead of holding up sign-ins

create table public.zincoffice_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  payload    jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 196608),
  updated_at timestamptz not null
);
comment on table public.zincoffice_state is 'Zinc Office: last snapshot from the owner''s PC. Read by the owner only; written only by zincoffice_push.';

alter table public.zincoffice_state enable row level security;
revoke all on public.zincoffice_state from public, anon, authenticated;
grant select on public.zincoffice_state to authenticated;
create policy zincoffice_state_own on public.zincoffice_state for select to authenticated
  using (user_id = (select auth.uid()));

-- The PC sends a snapshot, or null to remove it. Answers: unknown (not a connected PC), wait (less than a minute
-- since the last one, nothing stored), stored, cleared.
create function public.zincoffice_push(p_key text, p_payload jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return 'unknown'; end if;
  select user_id into v_user from public.zincusage_state
    where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if v_user is null then return 'unknown'; end if;
  if p_payload is null then
    delete from public.zincoffice_state where user_id = v_user;
    return 'cleared';
  end if;
  insert into public.zincoffice_state as s (user_id, payload, updated_at) values (v_user, p_payload, now())
    on conflict (user_id) do update set payload = excluded.payload, updated_at = excluded.updated_at
    where s.updated_at < now() - interval '1 minute';
  return case when found then 'stored' else 'wait' end;
end $$;

revoke all on function public.zincoffice_push(text, jsonb) from public, anon, authenticated;
grant execute on function public.zincoffice_push(text, jsonb) to anon;

commit;
