-- 1. save_lifecycle keeps the current security settings and its persistence guarantee.
-- EXPECT: 1 row, security_definer = false, function_config contains search_path, persists_offset_days = true, asserts_persistence = true.
select p.prosecdef as security_definer,
       p.proconfig as function_config,
       (pg_get_functiondef(p.oid) ilike '%offset_days%') as persists_offset_days,
       (pg_get_functiondef(p.oid) ilike '%save_mismatch%') as asserts_persistence
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'save_lifecycle'
  and pg_get_function_identity_arguments(p.oid) = 'p_stages jsonb, p_windows jsonb, p_updated_by_name text';

-- 2. A changed days-after-anchor offset persists and reads back.
-- EXPECT: 1 row, offset_days = 137. The transaction is rolled back, so stored values are unchanged afterwards.
begin;
do $$
declare
  v_stages jsonb;
  v_windows jsonb;
begin
  select jsonb_agg(jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'offset_months', t.offset_months,
    'offset_days', case when t.trigger_type = 'after_stage_done' then 137 else t.offset_days end
  ))
  into v_stages
  from public.stage_templates t;

  select jsonb_agg(jsonb_build_object(
    'key', w.key,
    'start_month', w.start_month,
    'start_day', w.start_day,
    'end_month', w.end_month,
    'end_day', w.end_day
  ))
  into v_windows
  from public.season_windows w;

  perform public.save_lifecycle(v_stages, v_windows, 'Migration 0014 check');
end;
$$;
select offset_days
from public.stage_templates
where trigger_type = 'after_stage_done';
rollback;

-- 3. Execute permissions stay authenticated-only.
-- EXPECT: 1 row, authenticated = true, anon = false, public_grant = false.
select has_function_privilege('authenticated', 'public.save_lifecycle(jsonb,jsonb,text)', 'EXECUTE') as authenticated,
       has_function_privilege('anon', 'public.save_lifecycle(jsonb,jsonb,text)', 'EXECUTE') as anon,
       exists(
         select 1
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         where n.nspname = 'public'
           and p.proname = 'save_lifecycle'
           and pg_get_function_identity_arguments(p.oid) = 'p_stages jsonb, p_windows jsonb, p_updated_by_name text'
           and a.grantee = 0
           and a.privilege_type = 'EXECUTE'
       ) as public_grant;
