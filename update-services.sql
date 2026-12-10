-- Vono Academy update: required services, logging services, corrections.
-- Run this once in the Clinic Rotation project's SQL Editor. Safe to run more than once.

-- The services a school requires, and how many of each
create table if not exists public.va_service_types (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  category text not null default '',
  name text not null,
  required int not null default 0,
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Each service logged for a student. Never deleted; a correction changes qty and is logged below.
create table if not exists public.va_service_logs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  service_type_id uuid not null references public.va_service_types(id) on delete cascade,
  qty int not null check (qty >= 0),
  batch_id uuid not null,
  logged_by uuid,
  logged_by_name text,
  logged_at timestamptz not null default now()
);
create index if not exists va_service_logs_student on public.va_service_logs (student_id, logged_at);

create table if not exists public.va_service_edits (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  log_id uuid not null references public.va_service_logs(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  old_qty int not null,
  new_qty int not null,
  reason text not null,
  edited_by uuid,
  edited_by_name text,
  edited_at timestamptz not null default now()
);

alter table public.va_service_types enable row level security;
alter table public.va_service_logs enable row level security;
alter table public.va_service_edits enable row level security;

drop policy if exists stypes_read on public.va_service_types;
create policy stypes_read on public.va_service_types for select to authenticated using (school_id = public.va_my_school());
drop policy if exists stypes_write on public.va_service_types;
create policy stypes_write on public.va_service_types for all to authenticated
  using (school_id = public.va_my_school() and public.va_is_director())
  with check (school_id = public.va_my_school() and public.va_is_director());

drop policy if exists slogs_read on public.va_service_logs;
create policy slogs_read on public.va_service_logs for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
         or student_id in (select id from public.va_students where user_id = auth.uid()));

drop policy if exists sedits_read on public.va_service_edits;
create policy sedits_read on public.va_service_edits for select to authenticated
  using (school_id = public.va_my_school() and public.va_is_staff());

-- Instructor logs services for one student: p_items = [{"type": "<service type id>", "qty": 2}, ...]
create or replace function public.va_log_services(p_student uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare st record; it jsonb; b uuid := gen_random_uuid(); nm text; n int := 0; q int; tid uuid;
begin
  if not public.va_is_staff() then raise exception 'Only staff can log services'; end if;
  select * into st from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  select coalesce(name, email) into nm from va_staff where user_id = auth.uid();
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    q := (it->>'qty')::int;
    tid := (it->>'type')::uuid;
    if q is null or q <= 0 then continue; end if;
    if q > 50 then raise exception 'That is more than 50 of one service at once. Check the number.'; end if;
    if not exists (select 1 from va_service_types where id = tid and school_id = st.school_id) then
      raise exception 'Unknown service';
    end if;
    insert into va_service_logs (school_id, student_id, service_type_id, qty, batch_id, logged_by, logged_by_name)
    values (st.school_id, st.id, tid, q, b, auth.uid(), nm);
    n := n + q;
  end loop;
  if n = 0 then raise exception 'Add at least one service first'; end if;
  return n;
end $$;

-- Fix a logged service (0 removes it). Always needs a reason and is recorded.
create or replace function public.va_correct_service(p_log uuid, p_qty int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare l record; nm text;
begin
  if not public.va_is_staff() then raise exception 'Only staff can correct services'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  if p_qty is null or p_qty < 0 or p_qty > 50 then raise exception 'Enter a number from 0 to 50'; end if;
  select * into l from va_service_logs where id = p_log and school_id = public.va_my_school();
  if not found then raise exception 'Service entry not found'; end if;
  if l.qty = p_qty then raise exception 'That is the same number as before'; end if;
  select coalesce(name, email) into nm from va_staff where user_id = auth.uid();
  insert into va_service_edits (school_id, log_id, student_id, old_qty, new_qty, reason, edited_by, edited_by_name)
  values (l.school_id, l.id, l.student_id, l.qty, p_qty, trim(p_reason), auth.uid(), nm);
  update va_service_logs set qty = p_qty where id = l.id;
end $$;

-- Total of each service per visible student (students see only their own)
create or replace function public.va_service_totals() returns table (student_id uuid, service_type_id uuid, total bigint)
language sql stable security invoker set search_path = public as $$
  select student_id, service_type_id, sum(qty) from va_service_logs group by student_id, service_type_id;
$$;

revoke execute on function public.va_log_services(uuid, jsonb) from public, anon;
grant execute on function public.va_log_services(uuid, jsonb) to authenticated;
revoke execute on function public.va_correct_service(uuid, int, text) from public, anon;
grant execute on function public.va_correct_service(uuid, int, text) to authenticated;
revoke execute on function public.va_service_totals() from public, anon;
grant execute on function public.va_service_totals() to authenticated;
