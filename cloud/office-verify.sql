-- Reads only. Run it before and after office-schema.sql.
--   Before: usage_ok true, the other five false. After: all six true.
--   everything_else is a fingerprint of all tables, columns, constraints, indexes, functions, triggers, grants and policies that
--   are not Zinc Office's. It must be the same both times.
select
  to_regclass('public.zincoffice_state') is not null as office_table,
  coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.zincoffice_state')), false) as office_rls,
  (select count(*) = 1 and bool_and(cmd = 'SELECT' and roles = '{authenticated}' and qual like '%auth.uid()%') from pg_policies
    where schemaname = 'public' and tablename = 'zincoffice_state') is true as only_the_owner_policy,
  coalesce(has_table_privilege('authenticated', to_regclass('public.zincoffice_state'), 'select')
    and not has_table_privilege('authenticated', to_regclass('public.zincoffice_state'), 'insert, update, delete, truncate')
    and not has_table_privilege('anon', to_regclass('public.zincoffice_state'), 'select, insert, update, delete, truncate'), false) as grants_ok,
  coalesce(has_function_privilege('anon', to_regprocedure('public.zincoffice_push(text, jsonb)'), 'execute')
    and not has_function_privilege('authenticated', to_regprocedure('public.zincoffice_push(text, jsonb)'), 'execute'), false) as push_ok,
  (select relrowsecurity from pg_class where oid = to_regclass('public.zincusage_state'))
    and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'zincusage\_%') = 3 as usage_ok,
  (select md5(string_agg(x, E'\n' order by x collate "C")) from (
    select concat_ws('|', 'r', c.oid::regclass, c.relkind, c.relowner::regrole, c.relrowsecurity, c.relforcerowsecurity, c.relacl) from pg_class c
      where relnamespace in (select oid from pg_namespace where nspname in ('public', 'acadex_private')) and relname not like 'zincoffice\_%'
    union all select concat_ws('|', 'a', attrelid::regclass, attname, atttypid::regtype, attnotnull, attacl, (select pg_get_expr(adbin, adrelid) from pg_attrdef where adrelid = attrelid and adnum = attnum))
      from pg_attribute join pg_class c on c.oid = attrelid where attnum > 0 and not attisdropped and relnamespace in (select oid from pg_namespace where nspname in ('public', 'acadex_private')) and relname not like 'zincoffice\_%'
    union all select concat_ws('|', 'c', conrelid::regclass, conname, pg_get_constraintdef(oid)) from pg_constraint
      where connamespace in (select oid from pg_namespace where nspname in ('public', 'acadex_private')) and conname not like 'zincoffice\_%'
    union all select concat_ws('|', 'i', indexrelid::regclass, pg_get_indexdef(indexrelid)) from pg_index
      where indexrelid::regclass::text !~ 'zincoffice_' and indrelid in (select oid from pg_class where relnamespace in (select oid from pg_namespace where nspname in ('public', 'acadex_private')))
    union all select concat_ws('|', 'f', p.oid::regprocedure, p.proowner::regrole, p.proacl, md5(pg_get_functiondef(p.oid))) from pg_proc p
      where pronamespace in (select oid from pg_namespace where nspname in ('public', 'acadex_private')) and prokind in ('f', 'p') and proname not like 'zincoffice\_%'
    union all select concat_ws('|', 't', pg_get_triggerdef(oid), tgenabled) from pg_trigger where not tgisinternal
    union all select concat_ws('|', 'p', schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check) from pg_policies where tablename not like 'zincoffice\_%'
  ) as t(x)) as everything_else;
