-- 在 Supabase SQL Editor 中执行。每次招新通过 cycle 区分，历史数据不会互相冲突。
create table if not exists public.applications (
  id bigint generated always as identity primary key,
  cycle text not null,
  name text not null check (char_length(btrim(name)) between 2 and 40),
  phone text not null check (phone ~ '^1[3-9][0-9]{9}$'),
  email text not null check (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'),
  grade text not null check (grade in ('大一', '大二', '大三', '大四', '研究生')),
  track text not null check (track in ('mechanical', 'embedded', 'vision', 'promotion', 'support')),
  hours text not null check (hours in ('4-6', '6-10', '10+')),
  message text not null default '',
  source text,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now(),
  constraint applications_cycle_phone_unique unique (cycle, phone),
  constraint applications_cycle_email_unique unique (cycle, email)
);

create index if not exists applications_cycle_created_at_idx
  on public.applications (cycle, created_at desc);

alter table public.applications enable row level security;

-- 前端只能新增，不能通过公开 API 查询、修改或删除报名信息。
revoke all on table public.applications from anon, authenticated;
grant insert on table public.applications to anon;

drop policy if exists "public_can_submit_applications" on public.applications;
create policy "public_can_submit_applications"
  on public.applications
  for insert
  to anon
  with check (true);
