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
