-- Vono Academy update: breaks, online days, online-hours limit, removing online credit.
-- Run this once in the Clinic Rotation project's SQL Editor (after the main schema.sql).
-- Safe to run more than once.

-- Breaks (date ranges), online-hours limit, and hybrid online days.
-- These lines are safe to run again on a database that already has the tables.
alter table public.va_schools add column if not exists breaks jsonb not null default '[]';      -- [{"name","start","end"}]
alter table public.va_schools add column if not exists online_hours_cap numeric;                -- blank = no limit
alter table public.va_classes add column if not exists online_days jsonb not null default '{}'; -- {"5": 6} = Friday online, 6 hrs

-- Online days a student did not get credit for. Kept forever; restoring marks it restored.
create table if not exists public.va_online_removals (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  day date not null,
  reason text not null,
  removed_by uuid,
  removed_by_name text,
  removed_at timestamptz not null default now(),
  restored_by uuid,
  restored_by_name text,
  restored_at timestamptz
);
create unique index if not exists va_online_removals_active on public.va_online_removals (student_id, day) where restored_at is null;

alter table public.va_online_removals enable row level security;

drop policy if exists removals_read on public.va_online_removals;
create policy removals_read on public.va_online_removals for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
         or student_id in (select id from public.va_students where user_id = auth.uid()));

-- ---------- Online-day credit (always logged) ----------

create or replace function public.va_remove_online_credit(p_student uuid, p_day date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare st record; nid uuid; nm text;
begin
  if not public.va_is_staff() then raise exception 'Only staff can change online credit'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  select * into st from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if exists (select 1 from va_online_removals where student_id = st.id and day = p_day and restored_at is null) then
    raise exception 'Credit for that day is already removed';
  end if;
  select coalesce(name, email) into nm from va_staff where user_id = auth.uid();
  insert into va_online_removals (school_id, student_id, day, reason, removed_by, removed_by_name)
  values (st.school_id, st.id, p_day, trim(p_reason), auth.uid(), nm) returning id into nid;
  return nid;
end $$;

create or replace function public.va_restore_online_credit(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if not public.va_is_staff() then raise exception 'Only staff can change online credit'; end if;
  select coalesce(name, email) into nm from va_staff where user_id = auth.uid();
  update va_online_removals set restored_at = now(), restored_by = auth.uid(), restored_by_name = nm
   where id = p_id and school_id = public.va_my_school() and restored_at is null;
  if not found then raise exception 'That removal was not found or is already restored'; end if;
end $$;

revoke execute on function public.va_remove_online_credit(uuid, date, text) from public, anon;
grant execute on function public.va_remove_online_credit(uuid, date, text) to authenticated;
revoke execute on function public.va_restore_online_credit(uuid) from public, anon;
grant execute on function public.va_restore_online_credit(uuid) to authenticated;
