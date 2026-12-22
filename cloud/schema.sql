-- ZincUsage phone page. One row per person: the latest numbers their PC sent.
-- Run once in the Supabase SQL Editor. Touches nothing that exists. Undo: cloud/schema.down.sql.
--   The PC has no login. It holds a random key that can only replace its owner's row; the database keeps only
--   the key's SHA-256. The signed-in owner registers that hash once (zincusage_connect).
begin;

create table public.zincusage_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  key_hash   text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  payload    jsonb check (payload is null or (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 196608)),
  updated_at timestamptz
);
comment on table public.zincusage_state is 'ZincUsage: latest usage numbers from the owner''s PC. Read by the owner only; written only by the functions below.';

alter table public.zincusage_state enable row level security;
revoke all on public.zincusage_state from public, anon, authenticated;
grant select (user_id, payload, updated_at) on public.zincusage_state to authenticated; -- never key_hash
create policy zincusage_state_own on public.zincusage_state for select to authenticated
  using (user_id = (select auth.uid()));

-- The signed-in owner connects a PC (or replaces the one connected before).
create function public.zincusage_connect(p_key_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  insert into public.zincusage_state (user_id, key_hash) values (auth.uid(), p_key_hash)
  on conflict (user_id) do update set key_hash = excluded.key_hash;
end $$;

-- The signed-in owner removes the connection and the numbers.
create function public.zincusage_disconnect() returns void
language sql security definer set search_path = '' as $$
  delete from public.zincusage_state where user_id = auth.uid();
$$;

-- The PC sends its numbers. False = unknown key. At most once a minute is stored.
create function public.zincusage_push(p_key text, p_payload jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return false; end if;
  select user_id into v_user from public.zincusage_state
    where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if v_user is null then return false; end if;
  update public.zincusage_state set payload = p_payload, updated_at = now()
    where user_id = v_user and (updated_at is null or updated_at < now() - interval '1 minute');
  return true;
end $$;

revoke all on function public.zincusage_connect(text), public.zincusage_disconnect(), public.zincusage_push(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.zincusage_connect(text), public.zincusage_disconnect() to authenticated;
grant execute on function public.zincusage_push(text, jsonb) to anon;

commit;
