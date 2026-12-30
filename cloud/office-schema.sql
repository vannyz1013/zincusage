-- PROPOSAL, NOT APPLIED. Zinc Office on the phone page, read-only. Do not run this without Luo's separate approval:
-- it adds to the Supabase project ZincUsage shares with ZincLog. Nothing in the app calls it yet.
--   Same sign-in and same pattern as schema.sql, but its own table, key and functions, so it can't touch usage or
--   ZincLog rows. The phone can only read; accepting work stays on the PC. Undo: office-schema.down.sql.
begin;

create table public.zincoffice_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  key_hash   text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  payload    jsonb check (payload is null or (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 196608)),
  updated_at timestamptz
);
comment on table public.zincoffice_state is 'Zinc Office: a read-only copy of the owner''s open tasks. Read by the owner only; written only by the functions below.';

alter table public.zincoffice_state enable row level security;
revoke all on public.zincoffice_state from public, anon, authenticated;
grant select (user_id, payload, updated_at) on public.zincoffice_state to authenticated; -- never key_hash
create policy zincoffice_state_own on public.zincoffice_state for select to authenticated
  using (user_id = (select auth.uid()));

create function public.zincoffice_connect(p_key_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  insert into public.zincoffice_state (user_id, key_hash) values (auth.uid(), p_key_hash)
  on conflict (user_id) do update set key_hash = excluded.key_hash;
end $$;

create function public.zincoffice_disconnect() returns void
language sql security definer set search_path = '' as $$
  delete from public.zincoffice_state where user_id = auth.uid();
$$;

create function public.zincoffice_push(p_key text, p_payload jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return false; end if;
  select user_id into v_user from public.zincoffice_state
    where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if v_user is null then return false; end if;
  update public.zincoffice_state set payload = p_payload, updated_at = now()
    where user_id = v_user and (updated_at is null or updated_at < now() - interval '1 minute');
  return true;
end $$;

revoke all on function public.zincoffice_connect(text), public.zincoffice_disconnect(), public.zincoffice_push(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.zincoffice_connect(text), public.zincoffice_disconnect() to authenticated;
grant execute on function public.zincoffice_push(text, jsonb) to anon;

commit;
