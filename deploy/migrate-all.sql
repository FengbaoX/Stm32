-- 在 Supabase SQL Editor 中执行。每次招新通过 cycle 区分，历史数据不会互相冲突。
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  cycle text not null,
  name text not null check (char_length(btrim(name)) between 2 and 40),
  phone text not null check (phone ~ '^1[3-9][0-9]{9}$'),
  email text not null check (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'),
  grade text not null check (grade in ('大一', '大二', '大三', '大四', '研究生')),
  track text not null check (track in ('mechanical', 'hardware', 'embedded', 'vision', 'promotion')),
  second_track text check (second_track is null or second_track in ('mechanical', 'hardware', 'embedded', 'vision', 'promotion')),
  accept_adjustment boolean not null default false,
  hours text not null check (hours in ('4-6', '6-10', '10+')),
  status text not null default '已提交',
  message text not null default '',
  source text,
  ip inet,
  user_agent text,
  privacy_consent_version text,
  privacy_consent_at timestamptz,
  cross_border_consent_version text,
  cross_border_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edit_count integer not null default 0,
  constraint applications_cycle_phone_unique unique (cycle, phone),
  constraint applications_cycle_email_unique unique (cycle, email),
  constraint applications_second_track_differs check (second_track is null or second_track <> track)
);

-- 让旧表也能安全补齐后续新增字段。
alter table public.applications
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists edit_count integer not null default 0,
  add column if not exists second_track text,
  add column if not exists accept_adjustment boolean not null default false,
  add column if not exists status text not null default '已提交',
  add column if not exists privacy_consent_version text,
  add column if not exists privacy_consent_at timestamptz,
  add column if not exists cross_border_consent_version text,
  add column if not exists cross_border_consent_at timestamptz;

create index if not exists applications_cycle_created_at_idx
  on public.applications (cycle, created_at desc);

create or replace function public.touch_application_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  new.edit_count = coalesce(old.edit_count, 0) + 1;
  return new;
end;
$$;

drop trigger if exists applications_touch_updated_at on public.applications;
create trigger applications_touch_updated_at
  before update on public.applications
  for each row
  execute function public.touch_application_updated_at();

alter table public.applications enable row level security;

-- 匿名用户不能直接访问报名表。只有通过 Supabase Auth 验证邮箱的用户，
-- 才能新增或修改自己的记录，并且不能修改 ID、招新周期和邮箱。
revoke all on table public.applications from anon, authenticated;
drop policy if exists "public_can_submit_applications" on public.applications;

grant select (
  id, cycle, name, phone, email, grade, track, second_track,
  accept_adjustment, hours, message, status, source, ip, user_agent,
  privacy_consent_version, privacy_consent_at,
  cross_border_consent_version, cross_border_consent_at,
  created_at, updated_at, edit_count
) on table public.applications to authenticated;

grant insert (
  cycle, name, phone, email, grade, track, second_track,
  accept_adjustment, hours, message, source, ip, user_agent,
  privacy_consent_version, privacy_consent_at,
  cross_border_consent_version, cross_border_consent_at
) on table public.applications to authenticated;

grant update (
  name, phone, grade, track, second_track, accept_adjustment,
  hours, message, source, ip, user_agent
) on table public.applications to authenticated;

drop policy if exists "authenticated_can_read_own_application" on public.applications;
create policy "authenticated_can_read_own_application"
  on public.applications
  for select
  to authenticated
  using (lower(auth.jwt() ->> 'email') = lower(email));

drop policy if exists "authenticated_can_insert_own_application" on public.applications;
create policy "authenticated_can_insert_own_application"
  on public.applications
  for insert
  to authenticated
  with check (lower(auth.jwt() ->> 'email') = lower(email));

drop policy if exists "authenticated_can_update_own_application" on public.applications;
create policy "authenticated_can_update_own_application"
  on public.applications
  for update
  to authenticated
  using (lower(auth.jwt() ->> 'email') = lower(email))
  with check (lower(auth.jwt() ->> 'email') = lower(email));

-- ===== 自建 /admin 后台 =====
-- 新项目可直接执行本文件；已有项目请执行 deploy/admin.sql。

create table if not exists public.staff_profiles (
  email text primary key,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  role text not null default 'interviewer' check (role in ('admin', 'interviewer', 'full_interviewer')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email = lower(email) and char_length(email) between 3 and 120)
);

create table if not exists public.interview_assignments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  interviewer_email text not null references public.staff_profiles(email) on delete restrict,
  assigned_by text,
  created_at timestamptz not null default now(),
  unique (application_id, interviewer_email)
);

create table if not exists public.interview_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  reviewer_email text not null references public.staff_profiles(email) on delete restrict,
  reviewer_name text not null default '',
  reviewer_role text not null default 'interviewer' check (reviewer_role in ('interviewer', 'full_interviewer', 'admin')),
  score_technical smallint check (score_technical between 1 and 5),
  score_project smallint check (score_project between 1 and 5),
  score_problem_solving smallint check (score_problem_solving between 1 and 5),
  score_communication smallint check (score_communication between 1 and 5),
  score_motivation smallint check (score_motivation between 1 and 5),
  score_overall smallint check (score_overall between 1 and 5),
  recommendation text check (
    recommendation is null or recommendation in ('strong_yes', 'yes', 'hold', 'no')
  ),
  notes text not null default '' check (char_length(notes) <= 2000),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_id, reviewer_email)
);

create table if not exists public.application_events (
  id bigint generated by default as identity primary key,
  application_id uuid not null references public.applications(id) on delete cascade,
  actor_email text not null,
  event_type text not null check (event_type in ('status_changed', 'assignments_changed')),
  from_status text,
  to_status text,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

alter table public.staff_profiles
  drop constraint if exists staff_profiles_role_check;
alter table public.staff_profiles
  add constraint staff_profiles_role_check
  check (role in ('admin', 'interviewer', 'full_interviewer'));

alter table public.interview_reviews
  add column if not exists reviewer_role text not null default 'interviewer';
alter table public.interview_reviews
  drop constraint if exists interview_reviews_reviewer_role_check;
alter table public.interview_reviews
  add constraint interview_reviews_reviewer_role_check
  check (reviewer_role in ('interviewer', 'full_interviewer', 'admin'));

create index if not exists interview_assignments_email_idx
  on public.interview_assignments (interviewer_email, created_at desc);

create index if not exists interview_assignments_application_idx
  on public.interview_assignments (application_id);

create index if not exists interview_reviews_application_idx
  on public.interview_reviews (application_id, submitted_at desc);

create index if not exists application_events_application_idx
  on public.application_events (application_id, created_at desc);


create table if not exists public.admin_audit_logs (
  id bigint generated by default as identity primary key,
  actor_email text not null,
  action text not null check (action in ('applications_exported')),
  target_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(target_ids) = 'array'),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs (created_at desc);

create or replace function public.touch_admin_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists staff_profiles_touch_updated_at on public.staff_profiles;
create trigger staff_profiles_touch_updated_at
  before update on public.staff_profiles
  for each row
  execute function public.touch_admin_updated_at();

drop trigger if exists interview_reviews_touch_updated_at on public.interview_reviews;
create trigger interview_reviews_touch_updated_at
  before update on public.interview_reviews
  for each row
  execute function public.touch_admin_updated_at();

alter table public.staff_profiles enable row level security;
alter table public.interview_assignments enable row level security;
alter table public.interview_reviews enable row level security;
alter table public.application_events enable row level security;
alter table public.admin_audit_logs enable row level security;

revoke all on table public.staff_profiles from anon, authenticated;
revoke all on table public.interview_assignments from anon, authenticated;
revoke all on table public.interview_reviews from anon, authenticated;
revoke all on table public.application_events from anon, authenticated;
revoke all on table public.admin_audit_logs from anon, authenticated;
grant all on table public.admin_audit_logs to service_role;
grant usage, select on sequence public.admin_audit_logs_id_seq to service_role;

-- 管理员只改 status 时不应增加申请人的“信息修改次数”。
create or replace function public.touch_application_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  if (
    new.name,
    new.phone,
    new.grade,
    new.track,
    new.second_track,
    new.accept_adjustment,
    new.hours,
    new.message,
    new.source,
    new.ip,
    new.user_agent
  ) is distinct from (
    old.name,
    old.phone,
    old.grade,
    old.track,
    old.second_track,
    old.accept_adjustment,
    old.hours,
    old.message,
    old.source,
    old.ip,
    old.user_agent
  ) then
    new.edit_count = coalesce(old.edit_count, 0) + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists applications_touch_updated_at on public.applications;
create trigger applications_touch_updated_at
  before update on public.applications
  for each row
  execute function public.touch_application_updated_at();


-- ===== 现有数据迁移与权限更新 =====

-- 在 Supabase SQL Editor 中执行一次。
-- 1. 修复失败提交会消耗 bigint identity ID、导致 ID 跳号的问题。
-- 2. 将“机械硬件”拆成 mechanical / hardware。
-- 3. 删除单独的 support 组，宣传组是非技术组。

begin;

update public.applications
set track = 'promotion'
where track = 'support';

alter table public.applications
  drop constraint if exists applications_track_check;

alter table public.applications
  add constraint applications_track_check
  check (track in ('mechanical', 'hardware', 'embedded', 'vision', 'promotion'));

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'applications'
      and column_name = 'id'
      and data_type in ('bigint', 'integer', 'smallint')
  ) then
    alter table public.applications add column if not exists id_uuid uuid;
    update public.applications
      set id_uuid = gen_random_uuid()
      where id_uuid is null;
    alter table public.applications
      alter column id_uuid set default gen_random_uuid();
    alter table public.applications
      alter column id_uuid set not null;
    alter table public.applications
      drop constraint if exists applications_pkey;
    alter table public.applications
      drop column id;
    alter table public.applications
      rename column id_uuid to id;
    alter table public.applications
      add constraint applications_pkey primary key (id);
  end if;
end $$;

drop sequence if exists public.applications_id_seq;

commit;

-- 支持第二志愿和服从调剂。
alter table public.applications
  add column if not exists second_track text,
  add column if not exists accept_adjustment boolean not null default false;

alter table public.applications
  drop constraint if exists applications_second_track_check;
alter table public.applications
  add constraint applications_second_track_check
  check (second_track is null or second_track in ('mechanical', 'hardware', 'embedded', 'vision', 'promotion'));

alter table public.applications
  drop constraint if exists applications_second_track_differs;
alter table public.applications
  add constraint applications_second_track_differs
  check (second_track is null or second_track <> track);

-- 报名状态由管理员在 Supabase Table Editor 中更新。
alter table public.applications
  add column if not exists status text not null default '已提交',
  add column if not exists privacy_consent_version text,
  add column if not exists privacy_consent_at timestamptz,
  add column if not exists cross_border_consent_version text,
  add column if not exists cross_border_consent_at timestamptz;

-- 数据最小化：清除历史报名记录中的原始 IP 和浏览器标识。
-- 云服务商仍可能在短期安全日志中保留访问信息，但报名表不再保存这些字段。
update public.applications
set ip = null,
    user_agent = null
where ip is not null or user_agent is not null;

-- 允许申请人在招新截止前使用已验证邮箱更新自己的报名信息。
alter table public.applications
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists edit_count integer not null default 0;

create or replace function public.touch_application_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  new.edit_count = coalesce(old.edit_count, 0) + 1;
  return new;
end;
$$;

drop trigger if exists applications_touch_updated_at on public.applications;
create trigger applications_touch_updated_at
  before update on public.applications
  for each row
  execute function public.touch_application_updated_at();

revoke all on table public.applications from anon, authenticated;
drop policy if exists "public_can_submit_applications" on public.applications;

grant select (
  id, cycle, name, phone, email, grade, track, second_track,
  accept_adjustment, hours, message, status, source, ip, user_agent,
  privacy_consent_version, privacy_consent_at,
  cross_border_consent_version, cross_border_consent_at,
  created_at, updated_at, edit_count
) on table public.applications to authenticated;

grant insert (
  cycle, name, phone, email, grade, track, second_track,
  accept_adjustment, hours, message, source, ip, user_agent,
  privacy_consent_version, privacy_consent_at,
  cross_border_consent_version, cross_border_consent_at
) on table public.applications to authenticated;

grant update (
  name, phone, grade, track, second_track, accept_adjustment,
  hours, message, source, ip, user_agent
) on table public.applications to authenticated;

drop policy if exists "authenticated_can_read_own_application" on public.applications;
create policy "authenticated_can_read_own_application"
  on public.applications
  for select
  to authenticated
  using (lower(auth.jwt() ->> 'email') = lower(email));

drop policy if exists "authenticated_can_insert_own_application" on public.applications;
create policy "authenticated_can_insert_own_application"
  on public.applications
  for insert
  to authenticated
  with check (lower(auth.jwt() ->> 'email') = lower(email));

drop policy if exists "authenticated_can_update_own_application" on public.applications;
create policy "authenticated_can_update_own_application"
  on public.applications
  for update
  to authenticated
  using (lower(auth.jwt() ->> 'email') = lower(email))
  with check (lower(auth.jwt() ->> 'email') = lower(email));


-- ===== 管理后台表与角色迁移 =====

-- 自建 /admin 后台所需的角色、分配、面试评价和审计表。
-- 在 Supabase SQL Editor 中执行一次；执行前请确保 applications 表已经存在。

create table if not exists public.staff_profiles (
  email text primary key,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  role text not null default 'interviewer' check (role in ('admin', 'interviewer', 'full_interviewer')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email = lower(email) and char_length(email) between 3 and 120)
);

create table if not exists public.interview_assignments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  interviewer_email text not null references public.staff_profiles(email) on delete restrict,
  assigned_by text,
  created_at timestamptz not null default now(),
  unique (application_id, interviewer_email)
);

create table if not exists public.interview_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  reviewer_email text not null references public.staff_profiles(email) on delete restrict,
  reviewer_name text not null default '',
  reviewer_role text not null default 'interviewer' check (reviewer_role in ('interviewer', 'full_interviewer', 'admin')),
  score_technical smallint check (score_technical between 1 and 5),
  score_project smallint check (score_project between 1 and 5),
  score_problem_solving smallint check (score_problem_solving between 1 and 5),
  score_communication smallint check (score_communication between 1 and 5),
  score_motivation smallint check (score_motivation between 1 and 5),
  score_overall smallint check (score_overall between 1 and 5),
  recommendation text check (
    recommendation is null or recommendation in ('strong_yes', 'yes', 'hold', 'no')
  ),
  notes text not null default '' check (char_length(notes) <= 2000),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_id, reviewer_email)
);

create table if not exists public.application_events (
  id bigint generated by default as identity primary key,
  application_id uuid not null references public.applications(id) on delete cascade,
  actor_email text not null,
  event_type text not null check (event_type in ('status_changed', 'assignments_changed')),
  from_status text,
  to_status text,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

alter table public.staff_profiles
  drop constraint if exists staff_profiles_role_check;
alter table public.staff_profiles
  add constraint staff_profiles_role_check
  check (role in ('admin', 'interviewer', 'full_interviewer'));

alter table public.interview_reviews
  add column if not exists reviewer_role text not null default 'interviewer';
alter table public.interview_reviews
  drop constraint if exists interview_reviews_reviewer_role_check;
alter table public.interview_reviews
  add constraint interview_reviews_reviewer_role_check
  check (reviewer_role in ('interviewer', 'full_interviewer', 'admin'));

create index if not exists interview_assignments_email_idx
  on public.interview_assignments (interviewer_email, created_at desc);

create index if not exists interview_assignments_application_idx
  on public.interview_assignments (application_id);

create index if not exists interview_reviews_application_idx
  on public.interview_reviews (application_id, submitted_at desc);

create index if not exists application_events_application_idx
  on public.application_events (application_id, created_at desc);


create table if not exists public.admin_audit_logs (
  id bigint generated by default as identity primary key,
  actor_email text not null,
  action text not null check (action in ('applications_exported')),
  target_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(target_ids) = 'array'),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs (created_at desc);

create or replace function public.touch_admin_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists staff_profiles_touch_updated_at on public.staff_profiles;
create trigger staff_profiles_touch_updated_at
  before update on public.staff_profiles
  for each row
  execute function public.touch_admin_updated_at();

drop trigger if exists interview_reviews_touch_updated_at on public.interview_reviews;
create trigger interview_reviews_touch_updated_at
  before update on public.interview_reviews
  for each row
  execute function public.touch_admin_updated_at();

-- 后台表只允许服务端 service_role 访问，不给 anon 或普通 authenticated 用户策略。
alter table public.staff_profiles enable row level security;
alter table public.interview_assignments enable row level security;
alter table public.interview_reviews enable row level security;
alter table public.application_events enable row level security;
alter table public.admin_audit_logs enable row level security;

revoke all on table public.staff_profiles from anon, authenticated;
revoke all on table public.interview_assignments from anon, authenticated;
revoke all on table public.interview_reviews from anon, authenticated;
revoke all on table public.application_events from anon, authenticated;
revoke all on table public.admin_audit_logs from anon, authenticated;
grant all on table public.admin_audit_logs to service_role;
grant usage, select on sequence public.admin_audit_logs_id_seq to service_role;

-- 第一次启用后台：把下面的邮箱和名字改成你自己的，然后执行。
-- 之后可以在 /admin 的“面试官”页面继续添加其他管理员或面试官。
--
-- insert into public.staff_profiles (email, display_name, role)
-- values ('you@example.com', '你的名字', 'admin')
-- on conflict (email) do update
-- set display_name = excluded.display_name,
--     role = 'admin',
--     active = true;

-- 管理员只改 status 时不应增加申请人的“信息修改次数”。
-- 申请人通过表单修改可编辑字段时仍会正常计数。
create or replace function public.touch_application_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  if (
    new.name,
    new.phone,
    new.grade,
    new.track,
    new.second_track,
    new.accept_adjustment,
    new.hours,
    new.message,
    new.source,
    new.ip,
    new.user_agent
  ) is distinct from (
    old.name,
    old.phone,
    old.grade,
    old.track,
    old.second_track,
    old.accept_adjustment,
    old.hours,
    old.message,
    old.source,
    old.ip,
    old.user_agent
  ) then
    new.edit_count = coalesce(old.edit_count, 0) + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists applications_touch_updated_at on public.applications;
create trigger applications_touch_updated_at
  before update on public.applications
  for each row
  execute function public.touch_application_updated_at();
