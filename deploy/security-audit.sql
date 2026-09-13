-- 在 Supabase SQL Editor 中执行。全程在事务中运行，结束后自动回滚。
-- 成功标准：输出 "security audit passed" 且没有抛出异常。

begin;

insert into public.applications (
  id, cycle, name, phone, email, grade, track, hours, message,
  privacy_consent_version, privacy_consent_at
)
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'security-audit',
    '审计用户甲',
    '13800138001',
    'security-audit-a@example.com',
    '大一',
    'embedded',
    '6-10',
    '隔离测试 A',
    'security-audit',
    now()
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'security-audit',
    '审计用户乙',
    '13800138002',
    'security-audit-b@example.com',
    '大一',
    'embedded',
    '6-10',
    '隔离测试 B',
    'security-audit',
    now()
  )
on conflict (id) do update
set name = excluded.name,
    email = excluded.email;

do $$
declare
  table_name text;
  rls_enabled boolean;
begin
  foreach table_name in array array[
    'applications',
    'staff_profiles',
    'interview_assignments',
    'interview_reviews',
    'application_events',
    'admin_audit_logs'
  ]
  loop
    select c.relrowsecurity
      into rls_enabled
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = table_name;

    if rls_enabled is distinct from true then
      raise exception 'RLS is not enabled on public.%', table_name;
    end if;
  end loop;
end $$;

do $$
begin
  if has_table_privilege('anon', 'public.applications', 'SELECT') then
    raise exception 'anon can select applications';
  end if;
  if has_table_privilege('anon', 'public.staff_profiles', 'SELECT') then
    raise exception 'anon can select staff_profiles';
  end if;
  if has_table_privilege('authenticated', 'public.staff_profiles', 'SELECT') then
    raise exception 'authenticated can select staff_profiles';
  end if;
  if has_table_privilege('authenticated', 'public.interview_assignments', 'SELECT') then
    raise exception 'authenticated can select interview_assignments';
  end if;
  if has_table_privilege('authenticated', 'public.interview_reviews', 'SELECT') then
    raise exception 'authenticated can select interview_reviews';
  end if;
  if has_column_privilege('authenticated', 'public.applications', 'status', 'UPDATE') then
    raise exception 'authenticated can update application status';
  end if;
end $$;

do $$
declare
  visible_count integer;
  changed_count integer;
begin
  perform set_config(
    'request.jwt.claims',
    '{"email":"security-audit-a@example.com"}',
    true
  );
  perform set_config('role', 'authenticated', true);

  select count(*)
    into visible_count
    from public.applications
   where cycle = 'security-audit';

  if visible_count <> 1 then
    raise exception 'RLS read isolation failed: visible rows = %', visible_count;
  end if;

  update public.applications
     set name = '不应修改他人'
   where cycle = 'security-audit'
     and email = 'security-audit-b@example.com';

  get diagnostics changed_count = row_count;
  if changed_count <> 0 then
    raise exception 'RLS update isolation failed: changed rows = %', changed_count;
  end if;

  update public.applications
     set name = '审计用户甲（已更新）'
   where cycle = 'security-audit'
     and email = 'security-audit-a@example.com';

  get diagnostics changed_count = row_count;
  if changed_count <> 1 then
    raise exception 'Own-row update failed: changed rows = %', changed_count;
  end if;
end $$;

reset role;
rollback;

select 'security audit passed' as result;
