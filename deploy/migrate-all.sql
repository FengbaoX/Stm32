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
  add column if not exists status text not null default '已提交';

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
  created_at, updated_at, edit_count
) on table public.applications to authenticated;

grant insert (
  cycle, name, phone, email, grade, track, second_track,
  accept_adjustment, hours, message, source, ip, user_agent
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
  created_at, updated_at, edit_count
) on table public.applications to authenticated;

grant insert (
  cycle, name, phone, email, grade, track, second_track,
  accept_adjustment, hours, message, source, ip, user_agent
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

-- 报名状态由管理员在 Supabase Table Editor 中更新。
alter table public.applications
  add column if not exists status text not null default '已提交';
