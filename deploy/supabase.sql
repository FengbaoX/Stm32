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

-- 前端只能新增，不能通过公开 API 查询、修改或删除报名信息。
revoke all on table public.applications from anon, authenticated;
grant insert on table public.applications to anon;
grant select, insert, update on table public.applications to authenticated;

drop policy if exists "public_can_submit_applications" on public.applications;
create policy "public_can_submit_applications"
  on public.applications
  for insert
  to anon
  with check (true);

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
