-- =====================================================================
-- Vono Academy: database setup
-- Every table and function starts with va_ so it can share a Supabase
-- project with other apps (such as Clinic Rotation) without clashing.
-- Run this whole file once in Supabase: SQL Editor -> New query -> Run.
-- Safe to run on a brand-new, empty project.
-- =====================================================================

-- ---------- Tables ----------

create table if not exists public.va_schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'America/New_York',
  required_hours numeric not null default 1528,
  absence_limit_hours numeric not null default 24,
  semester_start date,
  semester_end date,
  grace_minutes int not null default 5,
  warn_headsup numeric not null default 0.5,
  warn_serious numeric not null default 0.75,
  warn_alert numeric not null default 0.9,
  closed_dates date[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.va_classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  name text not null,
  days int[] not null default '{1,2,3,4,5}',          -- 0 = Sunday ... 6 = Saturday
  start_time time not null default '08:00',
  end_time time not null default '16:00',
  lunch_minutes int not null default 30,
  lunch_mode text not null default 'auto' check (lunch_mode in ('auto','clock')),
  auto_clockout time not null default '17:00',
  created_at timestamptz not null default now()
);

create table if not exists public.va_students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  class_id uuid references public.va_classes(id) on delete set null,
  first_name text not null,
  last_name text not null,
  student_code text not null,
  email text,
  start_date date not null default current_date,
  starting_hours numeric not null default 0,
  starting_absence_hours numeric not null default 0,
  active boolean not null default true,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.va_students add column if not exists starting_absence_hours numeric not null default 0;
create unique index if not exists va_students_code_uq on public.va_students (school_id, student_code);
create unique index if not exists va_students_email_uq on public.va_students (school_id, lower(email)) where email is not null;

create table if not exists public.va_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid not null references public.va_schools(id) on delete cascade,
  role text not null check (role in ('director','instructor')),
  name text,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.va_staff_invites (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  email text not null,
  name text,
  role text not null default 'instructor' check (role in ('director','instructor')),
  created_at timestamptz not null default now()
);
create unique index if not exists va_staff_invites_uq on public.va_staff_invites (school_id, lower(email));

create table if not exists public.va_punches (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  in_at timestamptz not null,
  out_at timestamptz,
  source text not null default 'kiosk' check (source in ('kiosk','offline','manual')),
  auto_closed boolean not null default false,
  flag_reviewed boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists va_punches_student_in on public.va_punches (student_id, in_at);
create index if not exists va_punches_open on public.va_punches (school_id) where out_at is null;

-- Every change to a time record is kept here. Nothing is ever deleted.
create table if not exists public.va_punch_edits (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  punch_id uuid not null references public.va_punches(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  action text not null check (action in ('edit','add')),
  old_in timestamptz,
  old_out timestamptz,
  new_in timestamptz,
  new_out timestamptz,
  reason text not null,
  edited_by uuid,
  edited_by_name text,
  edited_at timestamptz not null default now(),
  reviewed boolean not null default false
);

-- Breaks (date ranges), online-hours limit, and hybrid online days.
-- These lines are safe to run again on a database that already has the tables.
alter table public.va_schools add column if not exists breaks jsonb not null default '[]';      -- [{"name","start","end"}]
alter table public.va_schools add column if not exists online_hours_cap numeric;
alter table public.va_schools add column if not exists repeat_seconds int not null default 15;  -- wait before the same ID can clock in/out again                -- blank = no limit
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

-- ---------- Helper functions ----------

create or replace function public.va_my_school() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select school_id from va_staff where user_id = auth.uid()),
    (select school_id from va_students where user_id = auth.uid() limit 1));
$$;

create or replace function public.va_is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff where user_id = auth.uid());
$$;

create or replace function public.va_is_director() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff where user_id = auth.uid() and role = 'director');
$$;

-- ---------- Row-level security: who can see and change what ----------

alter table public.va_schools enable row level security;
alter table public.va_classes enable row level security;
alter table public.va_students enable row level security;
alter table public.va_staff enable row level security;
alter table public.va_staff_invites enable row level security;
alter table public.va_punches enable row level security;
alter table public.va_punch_edits enable row level security;
alter table public.va_online_removals enable row level security;

drop policy if exists schools_read on public.va_schools;
create policy schools_read on public.va_schools for select to authenticated using (id = public.va_my_school());
drop policy if exists schools_update on public.va_schools;
create policy schools_update on public.va_schools for update to authenticated
  using (id = public.va_my_school() and public.va_is_director()) with check (id = public.va_my_school());

drop policy if exists classes_read on public.va_classes;
create policy classes_read on public.va_classes for select to authenticated using (school_id = public.va_my_school());
drop policy if exists classes_write on public.va_classes;
create policy classes_write on public.va_classes for all to authenticated
  using (school_id = public.va_my_school() and public.va_is_director())
  with check (school_id = public.va_my_school() and public.va_is_director());

drop policy if exists students_read on public.va_students;
create policy students_read on public.va_students for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff()) or user_id = auth.uid());
drop policy if exists students_insert on public.va_students;
create policy students_insert on public.va_students for insert to authenticated
  with check (school_id = public.va_my_school() and public.va_is_director());
drop policy if exists students_update on public.va_students;
create policy students_update on public.va_students for update to authenticated
  using (school_id = public.va_my_school() and public.va_is_director())
  with check (school_id = public.va_my_school());

drop policy if exists staff_read on public.va_staff;
create policy staff_read on public.va_staff for select to authenticated
  using (school_id = public.va_my_school() and public.va_is_staff());
drop policy if exists staff_delete on public.va_staff;
create policy staff_delete on public.va_staff for delete to authenticated
  using (school_id = public.va_my_school() and public.va_is_director() and role <> 'director');

drop policy if exists invites_all on public.va_staff_invites;
create policy invites_all on public.va_staff_invites for all to authenticated
  using (school_id = public.va_my_school() and public.va_is_director())
  with check (school_id = public.va_my_school() and public.va_is_director());

-- Punches and edits can only be read here. They are created and changed
-- through the functions below, which always record who did what.
drop policy if exists punches_read on public.va_punches;
create policy punches_read on public.va_punches for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
         or student_id in (select id from public.va_students where user_id = auth.uid()));

drop policy if exists removals_read on public.va_online_removals;
create policy removals_read on public.va_online_removals for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
         or student_id in (select id from public.va_students where user_id = auth.uid()));

drop policy if exists edits_read on public.va_punch_edits;
create policy edits_read on public.va_punch_edits for select to authenticated
  using (school_id = public.va_my_school() and public.va_is_staff());

-- ---------- Account linking ----------

-- Called after every sign-in. Connects the account to its school by email:
-- staff invites first, then student records.
create or replace function public.va_link_account() returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  em text;
  confirmed timestamptz;
  r record;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  select role, school_id into r from va_staff where user_id = uid;
  if found then return json_build_object('role', r.role, 'school_id', r.school_id); end if;

  select id, school_id into r from va_students where user_id = uid limit 1;
  if found then return json_build_object('role', 'student', 'school_id', r.school_id); end if;

  select lower(email), email_confirmed_at into em, confirmed from auth.users where id = uid;
  if em is null or confirmed is null then return json_build_object('role', null); end if;

  select * into r from va_staff_invites where lower(email) = em order by created_at limit 1;
  if found then
    insert into va_staff (user_id, school_id, role, name, email) values (uid, r.school_id, r.role, r.name, em);
    delete from va_staff_invites where id = r.id;
    return json_build_object('role', r.role, 'school_id', r.school_id);
  end if;

  update va_students set user_id = uid
   where id = (select id from va_students where lower(email) = em and user_id is null and active
               order by created_at limit 1)
  returning school_id into r;
  if found then return json_build_object('role', 'student', 'school_id', r.school_id); end if;

  return json_build_object('role', null);
end $$;

-- Sets up a new school, with the caller as its director.
create or replace function public.va_create_school(p_school_name text, p_your_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  em text;
  sid uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if public.va_my_school() is not null then raise exception 'This account already belongs to a school'; end if;
  if coalesce(trim(p_school_name), '') = '' then raise exception 'Enter the school name'; end if;
  select lower(email) into em from auth.users where id = uid;
  insert into va_schools (name) values (trim(p_school_name)) returning id into sid;
  insert into va_staff (user_id, school_id, role, name, email) values (uid, sid, 'director', trim(p_your_name), em);
  insert into va_classes (school_id, name) values (sid, 'Day Class');
  return sid;
end $$;

-- ---------- Time clock ----------

-- Closes anyone who forgot to clock out, at their class's auto clock-out time,
-- and flags it for review.
create or replace function public.va_close_stale_punches() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with x as (
    select p.id,
           ((p.in_at at time zone sc.timezone)::date
              + case when (p.in_at at time zone sc.timezone)::time >= coalesce(c.auto_clockout, time '23:59')
                     then time '23:59' else coalesce(c.auto_clockout, time '23:59') end
           ) at time zone sc.timezone as cutoff
      from va_punches p
      join va_students st on st.id = p.student_id
      join va_schools sc on sc.id = p.school_id
      left join va_classes c on c.id = st.class_id
     where p.out_at is null and p.school_id = public.va_my_school()
  )
  update va_punches p set out_at = greatest(x.cutoff, p.in_at), auto_closed = true, flag_reviewed = false
    from x where x.id = p.id and now() > x.cutoff;
  get diagnostics n = row_count;
  return n;
end $$;

-- One tap at the time clock: clocks the student in, or out if already in.
-- p_at is only sent for clock-ins saved while the station was offline.
create or replace function public.va_kiosk_punch(p_code text, p_at timestamptz default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := public.va_my_school();
  st record;
  sc record;
  c record;
  op record;
  t timestamptz := coalesce(p_at, now());
  last_out timestamptz;
  act text;
  loc timestamp;
  late int := 0;
  wait interval;
begin
  if not public.va_is_staff() then raise exception 'Only staff can run the time clock'; end if;
  if p_at is not null and (p_at > now() + interval '5 minutes' or p_at < now() - interval '72 hours') then
    raise exception 'Saved clock time is out of range';
  end if;
  perform public.va_close_stale_punches();

  select * into sc from va_schools where id = sid;
  wait := make_interval(secs => coalesce(sc.repeat_seconds, 15));
  select * into st from va_students where school_id = sid and student_code = trim(p_code) and active;
  if not found then raise exception 'Student ID not found'; end if;
  select * into c from va_classes where id = st.class_id;

  select * into op from va_punches where student_id = st.id and out_at is null order by in_at desc limit 1;
  if found then
    if t - op.in_at < wait then
      return json_build_object('action','in','duplicate',true,'first_name',st.first_name,'last_name',st.last_name,'at',op.in_at);
    end if;
    if t < op.in_at then raise exception 'Clock-out time is before clock-in time'; end if;
    update va_punches set out_at = t where id = op.id;
    act := 'out';
  else
    select max(out_at) into last_out from va_punches where student_id = st.id;
    if last_out is not null and t - last_out < wait and last_out - t < wait then
      return json_build_object('action','out','duplicate',true,'first_name',st.first_name,'last_name',st.last_name,'at',last_out);
    end if;
    insert into va_punches (school_id, student_id, in_at, source, created_by)
    values (sid, st.id, t, case when p_at is null then 'kiosk' else 'offline' end, auth.uid());
    act := 'in';
    loc := t at time zone sc.timezone;
    if c.id is not null and extract(dow from loc)::int = any(c.days)
       and loc::time > c.start_time + make_interval(mins => sc.grace_minutes)
       and loc::time < c.end_time
       and not exists (select 1 from va_punches where student_id = st.id and in_at < t
                         and (in_at at time zone sc.timezone)::date = loc::date) then
      late := floor(extract(epoch from (loc::time - c.start_time)) / 60);
    end if;
  end if;

  return json_build_object('action', act, 'duplicate', false, 'first_name', st.first_name,
                           'last_name', st.last_name, 'at', t, 'late_minutes', late);
end $$;

-- ---------- Corrections (always logged) ----------

create or replace function public.va_edit_punch(p_id uuid, p_in timestamptz, p_out timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p record; nm text;
begin
  if not public.va_is_staff() then raise exception 'Only staff can change time records'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  if p_in is null then raise exception 'Clock-in time is required'; end if;
  if p_out is not null and p_out <= p_in then raise exception 'Clock-out must be after clock-in'; end if;
  select * into p from va_punches where id = p_id and school_id = public.va_my_school();
  if not found then raise exception 'Time record not found'; end if;
  select coalesce(name, email) into nm from va_staff where user_id = auth.uid();
  insert into va_punch_edits (school_id, punch_id, student_id, action, old_in, old_out, new_in, new_out, reason, edited_by, edited_by_name)
  values (p.school_id, p.id, p.student_id, 'edit', p.in_at, p.out_at, p_in, p_out, trim(p_reason), auth.uid(), nm);
  update va_punches set in_at = p_in, out_at = p_out, flag_reviewed = true where id = p.id;
end $$;

create or replace function public.va_add_punch(p_student uuid, p_in timestamptz, p_out timestamptz, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare st record; nid uuid; nm text;
begin
  if not public.va_is_staff() then raise exception 'Only staff can add time records'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  if p_in is null or p_out is null or p_out <= p_in then raise exception 'Enter a clock-in and a later clock-out'; end if;
  select * into st from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  select coalesce(name, email) into nm from va_staff where user_id = auth.uid();
  insert into va_punches (school_id, student_id, in_at, out_at, source, created_by, flag_reviewed)
  values (st.school_id, st.id, p_in, p_out, 'manual', auth.uid(), true) returning id into nid;
  insert into va_punch_edits (school_id, punch_id, student_id, action, new_in, new_out, reason, edited_by, edited_by_name)
  values (st.school_id, nid, st.id, 'add', p_in, p_out, trim(p_reason), auth.uid(), nm);
  return nid;
end $$;

create or replace function public.va_review_flag(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_is_staff() then raise exception 'Only staff can review flags'; end if;
  if p_kind = 'auto' then
    update va_punches set flag_reviewed = true where id = p_id and school_id = public.va_my_school();
  elsif p_kind = 'edit' then
    update va_punch_edits set reviewed = true where id = p_id and school_id = public.va_my_school();
  else
    raise exception 'Unknown flag type';
  end if;
end $$;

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

-- ---------- Hours totals ----------

-- Total minutes each visible student has been clocked in, with the class's
-- lunch taken out on full days when lunch is deducted automatically.
-- Runs with the caller's own permissions, so students only see themselves.
create or replace function public.va_student_totals() returns table (student_id uuid, worked_minutes numeric)
language sql stable security invoker set search_path = public as $$
  with p as (
    select pu.student_id,
           (pu.in_at at time zone sc.timezone)::date as d,
           extract(epoch from (coalesce(pu.out_at, now()) - pu.in_at)) / 60.0 as mins
      from va_punches pu join va_schools sc on sc.id = pu.school_id
  ), days as (
    select student_id, d, sum(mins) as mins from p group by student_id, d
  )
  select dd.student_id,
         sum(greatest(0, dd.mins - case
               when c.lunch_mode = 'auto'
                and dd.mins > extract(epoch from (c.end_time - c.start_time)) / 120.0
               then c.lunch_minutes else 0 end))::numeric
    from days dd
    join va_students st on st.id = dd.student_id
    left join va_classes c on c.id = st.class_id
   group by dd.student_id;
$$;

-- Signed-in users only.
revoke execute on function public.va_link_account() from public, anon;
grant execute on function public.va_link_account() to authenticated;
revoke execute on function public.va_create_school(text, text) from public, anon;
grant execute on function public.va_create_school(text, text) to authenticated;
revoke execute on function public.va_close_stale_punches() from public, anon;
grant execute on function public.va_close_stale_punches() to authenticated;
revoke execute on function public.va_kiosk_punch(text, timestamptz) from public, anon;
grant execute on function public.va_kiosk_punch(text, timestamptz) to authenticated;
revoke execute on function public.va_edit_punch(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.va_edit_punch(uuid, timestamptz, timestamptz, text) to authenticated;
revoke execute on function public.va_add_punch(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.va_add_punch(uuid, timestamptz, timestamptz, text) to authenticated;
revoke execute on function public.va_review_flag(text, uuid) from public, anon;
grant execute on function public.va_review_flag(text, uuid) to authenticated;
revoke execute on function public.va_student_totals() from public, anon;
grant execute on function public.va_student_totals() to authenticated;
revoke execute on function public.va_my_school() from public, anon;
grant execute on function public.va_my_school() to authenticated;
revoke execute on function public.va_is_staff() from public, anon;
grant execute on function public.va_is_staff() to authenticated;
revoke execute on function public.va_is_director() from public, anon;
grant execute on function public.va_is_director() to authenticated;
revoke execute on function public.va_remove_online_credit(uuid, date, text) from public, anon;
grant execute on function public.va_remove_online_credit(uuid, date, text) to authenticated;
revoke execute on function public.va_restore_online_credit(uuid) from public, anon;
grant execute on function public.va_restore_online_credit(uuid) to authenticated;

-- =====================================================================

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

-- =====================================================================
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.va_stations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null unique references public.va_schools(id) on delete cascade,
  username text not null,
  pass_hash text not null,
  active boolean not null default true,
  last_used timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists va_stations_username on public.va_stations (lower(username));

create table if not exists public.va_station_sessions (
  token uuid primary key default gen_random_uuid(),
  station_id uuid not null references public.va_stations(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- No one reads these tables directly; everything goes through the functions below.
alter table public.va_stations enable row level security;
alter table public.va_station_sessions enable row level security;

-- ---------- Shared time clock logic ----------

create or replace function public.va__close_stale(sid uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with x as (
    select p.id,
           ((p.in_at at time zone sc.timezone)::date
              + case when (p.in_at at time zone sc.timezone)::time >= coalesce(c.auto_clockout, time '23:59')
                     then time '23:59' else coalesce(c.auto_clockout, time '23:59') end
           ) at time zone sc.timezone as cutoff
      from va_punches p
      join va_students st on st.id = p.student_id
      join va_schools sc on sc.id = p.school_id
      left join va_classes c on c.id = st.class_id
     where p.out_at is null and p.school_id = sid
  )
  update va_punches p set out_at = greatest(x.cutoff, p.in_at), auto_closed = true, flag_reviewed = false
    from x where x.id = p.id and now() > x.cutoff;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.va__punch(sid uuid, p_code text, p_at timestamptz, actor uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  st record;
  sc record;
  c record;
  op record;
  t timestamptz := coalesce(p_at, now());
  last_out timestamptz;
  act text;
  loc timestamp;
  late int := 0;
  wait interval;
begin
  if p_at is not null and (p_at > now() + interval '5 minutes' or p_at < now() - interval '72 hours') then
    raise exception 'Saved clock time is out of range';
  end if;
  perform public.va__close_stale(sid);

  select * into sc from va_schools where id = sid;
  wait := make_interval(secs => coalesce(sc.repeat_seconds, 15));
  select * into st from va_students where school_id = sid and student_code = trim(p_code) and active;
  if not found then raise exception 'Student ID not found'; end if;
  select * into c from va_classes where id = st.class_id;

  select * into op from va_punches where student_id = st.id and out_at is null order by in_at desc limit 1;
  if found then
    if t - op.in_at < wait then
      return json_build_object('action','in','duplicate',true,'first_name',st.first_name,'last_name',st.last_name,'at',op.in_at);
    end if;
    if t < op.in_at then raise exception 'Clock-out time is before clock-in time'; end if;
    update va_punches set out_at = t where id = op.id;
    act := 'out';
  else
    select max(out_at) into last_out from va_punches where student_id = st.id;
    if last_out is not null and t - last_out < wait and last_out - t < wait then
      return json_build_object('action','out','duplicate',true,'first_name',st.first_name,'last_name',st.last_name,'at',last_out);
    end if;
    insert into va_punches (school_id, student_id, in_at, source, created_by)
    values (sid, st.id, t, case when p_at is null then 'kiosk' else 'offline' end, actor);
    act := 'in';
    loc := t at time zone sc.timezone;
    if c.id is not null and extract(dow from loc)::int = any(c.days)
       and loc::time > c.start_time + make_interval(mins => sc.grace_minutes)
       and loc::time < c.end_time
       and not exists (select 1 from va_punches where student_id = st.id and in_at < t
                         and (in_at at time zone sc.timezone)::date = loc::date) then
      late := floor(extract(epoch from (loc::time - c.start_time)) / 60);
    end if;
  end if;

  return json_build_object('action', act, 'duplicate', false, 'first_name', st.first_name,
                           'last_name', st.last_name, 'at', t, 'late_minutes', late);
end $$;

-- Staff signed in with their own account
create or replace function public.va_close_stale_punches() returns int
language sql security definer set search_path = public as $$
  select public.va__close_stale(public.va_my_school());
$$;

create or replace function public.va_kiosk_punch(p_code text, p_at timestamptz default null) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_is_staff() then raise exception 'Only staff can run the time clock'; end if;
  return public.va__punch(public.va_my_school(), p_code, p_at, auth.uid());
end $$;

-- ---------- Time clock login (director sets it up) ----------

create or replace function public.va_station_set(p_username text, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare sid uuid := public.va_my_school(); u text := lower(trim(coalesce(p_username, ''))); st record;
begin
  if not public.va_is_director() then raise exception 'Only the director can set the time clock login'; end if;
  if u !~ '^[a-z0-9._-]{3,40}$' then raise exception 'Username must be 3 to 40 letters, numbers, dots, dashes or underscores (no spaces)'; end if;
  select * into st from va_stations where school_id = sid;
  if p_password is null or p_password = '' then
    if not found then raise exception 'Enter a password'; end if;
  elsif length(p_password) < 8 then raise exception 'Password must be at least 8 characters';
  end if;
  if exists (select 1 from va_stations where lower(username) = u and school_id <> sid) then raise exception 'That username is taken. Try another.'; end if;
  if not found then
    insert into va_stations (school_id, username, pass_hash) values (sid, u, crypt(p_password, gen_salt('bf')));
  else
    update va_stations set username = u,
      pass_hash = case when coalesce(p_password, '') = '' then pass_hash else crypt(p_password, gen_salt('bf')) end
     where id = st.id;
    -- A new password signs out every time clock using the old one
    if coalesce(p_password, '') <> '' then delete from va_station_sessions where station_id = st.id; end if;
  end if;
end $$;

create or replace function public.va_station_set_active(p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare st record;
begin
  if not public.va_is_director() then raise exception 'Only the director can change the time clock login'; end if;
  update va_stations set active = p_active where school_id = public.va_my_school() returning * into st;
  if not found then raise exception 'Set up the time clock login first'; end if;
  if not p_active then delete from va_station_sessions where station_id = st.id; end if;
end $$;

create or replace function public.va_station_info() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_is_director() then
    (select json_build_object('username', username, 'active', active, 'last_used', last_used) from va_stations where school_id = public.va_my_school())
  end;
$$;

-- ---------- Time clock login (used on the tablet, no personal account) ----------

create or replace function public.va__station(p_token uuid) returns va_stations
language plpgsql security definer set search_path = public as $$
declare st va_stations;
begin
  select s.* into st from va_station_sessions x join va_stations s on s.id = x.station_id where x.token = p_token and s.active;
  if not found then raise exception 'Time clock is signed out. Sign in again.'; end if;
  update va_stations set last_used = now() where id = st.id;
  return st;
end $$;

create or replace function public.va_station_login(p_username text, p_password text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare st record; tok uuid; sc record;
begin
  select * into st from va_stations where lower(username) = lower(trim(coalesce(p_username, '')));
  if not found or not st.active or st.pass_hash <> crypt(coalesce(p_password, ''), st.pass_hash) then
    perform pg_sleep(1);
    raise exception 'Wrong username or password';
  end if;
  insert into va_station_sessions (station_id) values (st.id) returning token into tok;
  update va_stations set last_used = now() where id = st.id;
  select * into sc from va_schools where id = st.school_id;
  return json_build_object('token', tok, 'school_id', sc.id, 'school_name', sc.name, 'timezone', sc.timezone, 'username', st.username);
end $$;

-- Checks the password again (used to exit the time clock)
create or replace function public.va_station_verify(p_token uuid, p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare st va_stations := public.va__station(p_token);
begin
  if st.pass_hash <> crypt(coalesce(p_password, ''), st.pass_hash) then perform pg_sleep(1); return false; end if;
  return true;
end $$;

create or replace function public.va_station_logout(p_token uuid) returns void
language sql security definer set search_path = public as $$
  delete from va_station_sessions where token = p_token;
$$;

create or replace function public.va_station_school(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare st va_stations := public.va__station(p_token); sc record;
begin
  select * into sc from va_schools where id = st.school_id;
  return json_build_object('school_id', sc.id, 'school_name', sc.name, 'timezone', sc.timezone, 'username', st.username);
end $$;

-- Names and IDs only, so the clock can show who clocked in while the Wi-Fi is down
create or replace function public.va_station_roster(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare st va_stations := public.va__station(p_token);
begin
  return coalesce((select json_agg(json_build_object('id', id, 'first_name', first_name, 'last_name', last_name, 'student_code', student_code))
                     from va_students where school_id = st.school_id and active), '[]'::json);
end $$;

create or replace function public.va_station_punch(p_token uuid, p_code text, p_at timestamptz default null) returns json
language plpgsql security definer set search_path = public as $$
declare st va_stations := public.va__station(p_token);
begin
  return public.va__punch(st.school_id, p_code, p_at, null);
end $$;

create or replace function public.va_station_sweep(p_token uuid) returns int
language plpgsql security definer set search_path = public as $$
declare st va_stations := public.va__station(p_token);
begin
  return public.va__close_stale(st.school_id);
end $$;

-- Internal helpers: nobody calls these directly
revoke execute on function public.va__punch(uuid, text, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.va__close_stale(uuid) from public, anon, authenticated;
revoke execute on function public.va__station(uuid) from public, anon, authenticated;
-- Signed-in staff
revoke execute on function public.va_close_stale_punches() from public, anon;
grant execute on function public.va_close_stale_punches() to authenticated;
revoke execute on function public.va_kiosk_punch(text, timestamptz) from public, anon;
grant execute on function public.va_kiosk_punch(text, timestamptz) to authenticated;
revoke execute on function public.va_station_set(text, text) from public, anon;
grant execute on function public.va_station_set(text, text) to authenticated;
revoke execute on function public.va_station_set_active(boolean) from public, anon;
grant execute on function public.va_station_set_active(boolean) to authenticated;
revoke execute on function public.va_station_info() from public, anon;
grant execute on function public.va_station_info() to authenticated;
-- The time clock tablet (signed in with the time clock login, not a personal account)
grant execute on function public.va_station_login(text, text) to anon, authenticated;
grant execute on function public.va_station_verify(uuid, text) to anon, authenticated;
grant execute on function public.va_station_logout(uuid) to anon, authenticated;
grant execute on function public.va_station_school(uuid) to anon, authenticated;
grant execute on function public.va_station_roster(uuid) to anon, authenticated;
grant execute on function public.va_station_punch(uuid, text, timestamptz) to anon, authenticated;
grant execute on function public.va_station_sweep(uuid) to anon, authenticated;
