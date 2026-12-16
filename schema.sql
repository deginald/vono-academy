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

-- =====================================================================
alter table public.va_staff add column if not exists username text;
alter table public.va_staff add column if not exists perms text[] not null default '{}';
alter table public.va_staff add column if not exists must_change boolean not null default false;
alter table public.va_staff add column if not exists active boolean not null default true;
alter table public.va_staff add column if not exists last_sign_in timestamptz;
create unique index if not exists va_staff_username on public.va_staff (lower(username)) where username is not null;
alter table public.va_students add column if not exists username text;
create unique index if not exists va_students_username on public.va_students (lower(username)) where username is not null;

-- ---------- Access checks ----------

-- Everything a login can do. The director (who created the school) always has all of it.
create or replace function public.va_perms_of(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when s.role = 'director' then array['dashboard','students_view','students_edit','students_inactive','time_fix','online_credit','services_log','services_fix','flags_view','flags_review','clock','settings','services_setup','staff'] else s.perms end
    from va_staff s where s.user_id = uid and s.active;
$$;

create or replace function public.va_can(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p = any(public.va_perms_of(auth.uid())), false);
$$;

create or replace function public.va_is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff where user_id = auth.uid() and active);
$$;

create or replace function public.va_my_school() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select school_id from va_staff where user_id = auth.uid() and active),
    (select school_id from va_students where user_id = auth.uid() limit 1));
$$;

-- Who can change what
drop policy if exists schools_update on public.va_schools;
create policy schools_update on public.va_schools for update to authenticated
  using (id = public.va_my_school() and public.va_can('settings')) with check (id = public.va_my_school());
drop policy if exists classes_write on public.va_classes;
create policy classes_write on public.va_classes for all to authenticated
  using (school_id = public.va_my_school() and public.va_can('settings'))
  with check (school_id = public.va_my_school() and public.va_can('settings'));
drop policy if exists students_insert on public.va_students;
create policy students_insert on public.va_students for insert to authenticated
  with check (school_id = public.va_my_school() and public.va_can('students_edit'));
drop policy if exists students_update on public.va_students;
create policy students_update on public.va_students for update to authenticated
  using (school_id = public.va_my_school() and (public.va_can('students_edit') or public.va_can('students_inactive')))
  with check (school_id = public.va_my_school());
drop policy if exists staff_delete on public.va_staff;
drop policy if exists invites_all on public.va_staff_invites;
drop policy if exists stypes_write on public.va_service_types;
create policy stypes_write on public.va_service_types for all to authenticated
  using (school_id = public.va_my_school() and public.va_can('services_setup'))
  with check (school_id = public.va_my_school() and public.va_can('services_setup'));

-- ---------- Updated checks on existing actions ----------

create or replace function public.va_edit_punch(p_id uuid, p_in timestamptz, p_out timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p record; nm text;
begin
  if not public.va_can('time_fix') then raise exception 'Your login doesn''t allow fixing time records'; end if;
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
  if not public.va_can('time_fix') then raise exception 'Your login doesn''t allow adding time records'; end if;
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
  if not public.va_can('flags_review') then raise exception 'Your login doesn''t allow reviewing flags'; end if;
  if p_kind = 'auto' then
    update va_punches set flag_reviewed = true where id = p_id and school_id = public.va_my_school();
  elsif p_kind = 'edit' then
    update va_punch_edits set reviewed = true where id = p_id and school_id = public.va_my_school();
  else
    raise exception 'Unknown flag type';
  end if;
end $$;

create or replace function public.va_remove_online_credit(p_student uuid, p_day date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare st record; nid uuid; nm text;
begin
  if not public.va_can('online_credit') then raise exception 'Your login doesn''t allow changing online credit'; end if;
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
  if not public.va_can('online_credit') then raise exception 'Your login doesn''t allow changing online credit'; end if;
  select coalesce(name, email) into nm from va_staff where user_id = auth.uid();
  update va_online_removals set restored_at = now(), restored_by = auth.uid(), restored_by_name = nm
   where id = p_id and school_id = public.va_my_school() and restored_at is null;
  if not found then raise exception 'That removal was not found or is already restored'; end if;
end $$;

create or replace function public.va_log_services(p_student uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare st record; it jsonb; b uuid := gen_random_uuid(); nm text; n int := 0; q int; tid uuid;
begin
  if not public.va_can('services_log') then raise exception 'Your login doesn''t allow logging services'; end if;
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

create or replace function public.va_correct_service(p_log uuid, p_qty int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare l record; nm text;
begin
  if not public.va_can('services_fix') then raise exception 'Your login doesn''t allow fixing services'; end if;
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

create or replace function public.va_kiosk_punch(p_code text, p_at timestamptz default null) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_can('clock') then raise exception 'Your login doesn''t allow running the time clock'; end if;
  return public.va__punch(public.va_my_school(), p_code, p_at, auth.uid());
end $$;

create or replace function public.va_station_set(p_username text, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare sid uuid := public.va_my_school(); u text := lower(trim(coalesce(p_username, ''))); st record;
begin
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing logins'; end if;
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
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing logins'; end if;
  update va_stations set active = p_active where school_id = public.va_my_school() returning * into st;
  if not found then raise exception 'Set up the time clock login first'; end if;
  if not p_active then delete from va_station_sessions where station_id = st.id; end if;
end $$;

create or replace function public.va_station_info() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_can('staff') then
    (select json_build_object('username', username, 'active', active, 'last_used', last_used) from va_stations where school_id = public.va_my_school())
  end;
$$;

create or replace function public.va_link_account() returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  em text;
  confirmed timestamptz;
  r record;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  select * into r from va_staff where user_id = uid;
  if found then
    if not r.active then return json_build_object('role', null, 'inactive', true); end if;
    update va_staff set last_sign_in = now() where user_id = uid;
    return json_build_object('role', r.role, 'school_id', r.school_id, 'name', r.name, 'username', r.username,
      'must_change', r.must_change, 'perms', public.va_perms_of(uid));
  end if;

  select id, school_id, username into r from va_students where user_id = uid limit 1;
  if found then return json_build_object('role', 'student', 'school_id', r.school_id, 'username', r.username); end if;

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

-- ---------- Managing logins (from the Staff page) ----------

create or replace function public.va__username_ok(u text) returns text
language plpgsql immutable as $$
declare x text := lower(trim(coalesce(u, '')));
begin
  if x !~ '^[a-z0-9._-]{3,40}$' then raise exception 'Username must be 3 to 40 letters, numbers, dots, dashes or underscores (no spaces)'; end if;
  return x;
end $$;

create or replace function public.va__username_taken(u text, except_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff where lower(username) = lower(u) and user_id is distinct from except_user)
      or exists (select 1 from va_students where lower(username) = lower(u) and user_id is distinct from except_user)
      or exists (select 1 from va_stations where lower(username) = lower(u));
$$;

create or replace function public.va__perms_raw(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when role = 'director' then array['dashboard','students_view','students_edit','students_inactive','time_fix','online_credit','services_log','services_fix','flags_view','flags_review','clock','settings','services_setup','staff'] else perms end from va_staff where user_id = uid;
$$;

create or replace function public.va_staff_list() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_can('staff') then coalesce((
    select json_agg(json_build_object('user_id', user_id, 'name', name, 'username', username, 'role', role,
      'perms', public.va__perms_raw(user_id), 'active', active, 'must_change', must_change, 'last_sign_in', last_sign_in) order by created_at)
      from va_staff where school_id = public.va_my_school()), '[]'::json) end;
$$;



create or replace function public.va_staff_update(p_user uuid, p_name text, p_username text, p_perms text[]) returns void
language plpgsql security definer set search_path = public as $$
declare t record; u text;
begin
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing logins'; end if;
  select * into t from va_staff where user_id = p_user and school_id = public.va_my_school();
  if not found then raise exception 'Login not found'; end if;
  u := public.va__username_ok(p_username);
  if public.va__username_taken(u, p_user) then raise exception 'That username is taken. Try another.'; end if;
  if p_user = auth.uid() and t.role <> 'director' and not ('staff' = any(p_perms)) then
    raise exception 'You can''t remove your own access to Staff, or you''d be locked out';
  end if;
  update va_staff set name = nullif(trim(coalesce(p_name, '')), ''), username = u,
    perms = case when t.role = 'director' then perms else coalesce(p_perms, '{}') end
   where user_id = p_user;
end $$;

create or replace function public.va_staff_set_active(p_user uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing logins'; end if;
  if p_user = auth.uid() then raise exception 'You can''t turn off your own login'; end if;
  select * into t from va_staff where user_id = p_user and school_id = public.va_my_school();
  if not found then raise exception 'Login not found'; end if;
  if t.role = 'director' and not p_active then raise exception 'The director''s login can''t be turned off'; end if;
  update va_staff set active = p_active where user_id = p_user;
end $$;

-- Anyone signed in: choose a username (students), and mark a new password as chosen
create or replace function public.va_set_my_username(p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare u text := public.va__username_ok(p_username);
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if public.va__username_taken(u, auth.uid()) then raise exception 'That username is taken. Try another.'; end if;
  update va_students set username = u where user_id = auth.uid();
  if not found then raise exception 'Staff usernames are set on the Staff page'; end if;
  return u;
end $$;

create or replace function public.va_password_changed() returns void
language sql security definer set search_path = public as $$
  update va_staff set must_change = false where user_id = auth.uid();
$$;

-- ---------- Used only by the va-auth function on the server (never from the browser) ----------

create or replace function public.va_auth_email(p_username text) returns text
language sql stable security definer set search_path = public, auth as $$
  select u.email from auth.users u
   where u.id = coalesce(
     (select user_id from va_staff where lower(username) = lower(trim(p_username)) and active),
     (select user_id from va_students where lower(username) = lower(trim(p_username)) and active));
$$;

create or replace function public.va_admin_school(p_caller uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select school_id from va_staff where user_id = p_caller and active and 'staff' = any(public.va_perms_of(p_caller));
$$;

create or replace function public.va_username_free(p_username text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return not public.va__username_taken(public.va__username_ok(p_username), null);
end $$;

create or replace function public.va_staff_insert(p_caller uuid, p_user uuid, p_name text, p_username text, p_perms text[], p_must_change boolean) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va_admin_school(p_caller); u text := public.va__username_ok(p_username);
begin
  if sid is null then raise exception 'Your login doesn''t allow managing logins'; end if;
  if public.va__username_taken(u, null) then raise exception 'That username is taken. Try another.'; end if;
  insert into va_staff (user_id, school_id, role, name, username, perms, must_change)
  values (p_user, sid, 'instructor', nullif(trim(coalesce(p_name, '')), ''), u, coalesce(p_perms, '{}'), coalesce(p_must_change, true));
end $$;

create or replace function public.va_staff_target_ok(p_caller uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff t where t.user_id = p_target and t.school_id = public.va_admin_school(p_caller));
$$;

create or replace function public.va_staff_set_must_change(p_caller uuid, p_target uuid, p_must boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_staff_target_ok(p_caller, p_target) then raise exception 'Login not found'; end if;
  update va_staff set must_change = coalesce(p_must, true) where user_id = p_target;
end $$;

-- ---------- Permissions on functions ----------
revoke execute on function public.va_perms_of(uuid) from public, anon;
grant execute on function public.va_perms_of(uuid) to authenticated;
revoke execute on function public.va_can(text) from public, anon;
grant execute on function public.va_can(text) to authenticated;
revoke execute on function public.va_is_staff() from public, anon;
grant execute on function public.va_is_staff() to authenticated;
revoke execute on function public.va_my_school() from public, anon;
grant execute on function public.va_my_school() to authenticated;
revoke execute on function public.va_staff_list() from public, anon;
grant execute on function public.va_staff_list() to authenticated;
revoke execute on function public.va_staff_update(uuid, text, text, text[]) from public, anon;
grant execute on function public.va_staff_update(uuid, text, text, text[]) to authenticated;
revoke execute on function public.va_staff_set_active(uuid, boolean) from public, anon;
grant execute on function public.va_staff_set_active(uuid, boolean) to authenticated;
revoke execute on function public.va_set_my_username(text) from public, anon;
grant execute on function public.va_set_my_username(text) to authenticated;
revoke execute on function public.va_password_changed() from public, anon;
grant execute on function public.va_password_changed() to authenticated;
revoke execute on function public.va_edit_punch(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.va_edit_punch(uuid, timestamptz, timestamptz, text) to authenticated;
revoke execute on function public.va_add_punch(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.va_add_punch(uuid, timestamptz, timestamptz, text) to authenticated;
revoke execute on function public.va_review_flag(text, uuid) from public, anon;
grant execute on function public.va_review_flag(text, uuid) to authenticated;
revoke execute on function public.va_remove_online_credit(uuid, date, text) from public, anon;
grant execute on function public.va_remove_online_credit(uuid, date, text) to authenticated;
revoke execute on function public.va_restore_online_credit(uuid) from public, anon;
grant execute on function public.va_restore_online_credit(uuid) to authenticated;
revoke execute on function public.va_log_services(uuid, jsonb) from public, anon;
grant execute on function public.va_log_services(uuid, jsonb) to authenticated;
revoke execute on function public.va_correct_service(uuid, int, text) from public, anon;
grant execute on function public.va_correct_service(uuid, int, text) to authenticated;
revoke execute on function public.va_kiosk_punch(text, timestamptz) from public, anon;
grant execute on function public.va_kiosk_punch(text, timestamptz) to authenticated;
revoke execute on function public.va_station_set(text, text) from public, anon;
grant execute on function public.va_station_set(text, text) to authenticated;
revoke execute on function public.va_station_set_active(boolean) from public, anon;
grant execute on function public.va_station_set_active(boolean) to authenticated;
revoke execute on function public.va_station_info() from public, anon;
grant execute on function public.va_station_info() to authenticated;
revoke execute on function public.va_link_account() from public, anon;
grant execute on function public.va_link_account() to authenticated;
revoke execute on function public.va__perms_raw(uuid) from public, anon, authenticated;
revoke execute on function public.va__username_taken(text, uuid) from public, anon, authenticated;
revoke execute on function public.va_auth_email(text) from public, anon, authenticated;
grant execute on function public.va_auth_email(text) to service_role;
revoke execute on function public.va_admin_school(uuid) from public, anon, authenticated;
grant execute on function public.va_admin_school(uuid) to service_role;
revoke execute on function public.va_username_free(text) from public, anon, authenticated;
grant execute on function public.va_username_free(text) to service_role;
revoke execute on function public.va_staff_insert(uuid, uuid, text, text, text[], boolean) from public, anon, authenticated;
grant execute on function public.va_staff_insert(uuid, uuid, text, text, text[], boolean) to service_role;
revoke execute on function public.va_staff_target_ok(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_staff_target_ok(uuid, uuid) to service_role;
revoke execute on function public.va_staff_set_must_change(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.va_staff_set_must_change(uuid, uuid, boolean) to service_role;

-- =====================================================================
-- Owner dashboard, support view, lockout
-- ---------- New columns and tables ----------

alter table public.va_schools add column if not exists short_name text;
alter table public.va_schools add column if not exists street text;
alter table public.va_schools add column if not exists city text;
alter table public.va_schools add column if not exists state text;
alter table public.va_schools add column if not exists zip text;
alter table public.va_schools add column if not exists active boolean not null default true;
alter table public.va_schools add column if not exists lock_after int not null default 5;
alter table public.va_schools drop constraint if exists va_schools_lock_after_ck;
alter table public.va_schools add constraint va_schools_lock_after_ck check (lock_after between 3 and 20);

alter table public.va_staff add column if not exists failed_attempts int not null default 0;
alter table public.va_staff add column if not exists locked_at timestamptz;
alter table public.va_students add column if not exists failed_attempts int not null default 0;
alter table public.va_students add column if not exists locked_at timestamptz;
alter table public.va_students add column if not exists must_change boolean not null default false;

-- The owner of Vono Academy (you). Not part of any school, never locked out.
create table if not exists public.va_owners (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text,
  viewing_school uuid references public.va_schools(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.va_owners enable row level security;

-- The owner's private notes about each school
create table if not exists public.va_school_notes (
  school_id uuid primary key references public.va_schools(id) on delete cascade,
  contact text, phone text, plan text, start_date text, notes text,
  updated_at timestamptz not null default now()
);
alter table public.va_school_notes enable row level security;

-- Support view: a school lets the owner look (read only) for a set time
create table if not exists public.va_support_grants (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  reason text not null,
  granted_by uuid,
  granted_by_name text,
  granted_at timestamptz not null default now(),
  ends_at timestamptz not null,
  ended_early_at timestamptz
);
alter table public.va_support_grants enable row level security;

create table if not exists public.va_support_log (
  id bigserial primary key,
  school_id uuid not null references public.va_schools(id) on delete cascade,
  at timestamptz not null default now(),
  what text not null
);
alter table public.va_support_log enable row level security;

-- ---------- Who is who ----------

create or replace function public.va_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_owners where user_id = auth.uid());
$$;

create or replace function public.va__support_active(p_school uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_support_grants where school_id = p_school and ended_early_at is null and ends_at > now());
$$;

-- The school the owner is looking at right now, only while that school allows it
create or replace function public.va__owner_viewing() returns uuid
language sql stable security definer set search_path = public as $$
  select o.viewing_school from va_owners o
   where o.user_id = auth.uid() and o.viewing_school is not null and public.va__support_active(o.viewing_school);
$$;

-- A school that is turned off gives nobody access
create or replace function public.va_my_school() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.school_id from va_staff s join va_schools c on c.id = s.school_id where s.user_id = auth.uid() and s.active and c.active),
    (select s.school_id from va_students s join va_schools c on c.id = s.school_id where s.user_id = auth.uid() and c.active limit 1),
    public.va__owner_viewing());
$$;

-- Staff can read their school's records. The owner can too, only during support view.
create or replace function public.va_is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff s join va_schools c on c.id = s.school_id where s.user_id = auth.uid() and s.active and c.active)
      or public.va__owner_viewing() is not null;
$$;

create or replace function public.va_perms_of(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when s.role = 'director' then array['dashboard','students_view','students_edit','students_inactive','time_fix','online_credit','services_log','services_fix','flags_view','flags_review','clock','settings','services_setup','staff'] else s.perms end
    from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid and s.active and c.active;
$$;

create or replace function public.va_link_account() returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r record; em text; v uuid;
begin
  if uid is null then return json_build_object('role', null); end if;
  if exists (select 1 from va_owners where user_id = uid) then
    v := public.va__owner_viewing();
    return json_build_object('role', 'owner', 'name', (select name from va_owners where user_id = uid), 'viewing', v,
      'viewing_name', (select name from va_schools where id = v),
      'perms', case when v is null then '{}'::text[] else array['dashboard','students_view','flags_view'] end);
  end if;
  select s.*, c.active as school_on into r from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if not r.active then return json_build_object('role', null, 'inactive', true); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true, 'is_director', r.role = 'director'); end if;
    update va_staff set last_sign_in = now() where user_id = uid;
    return json_build_object('role', r.role, 'school_id', r.school_id, 'name', r.name, 'username', r.username,
      'must_change', r.must_change, 'perms', public.va_perms_of(uid));
  end if;
  select s.id, s.school_id, s.username, s.locked_at, s.must_change, c.active as school_on into r
    from va_students s join va_schools c on c.id = s.school_id where s.user_id = uid limit 1;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true); end if;
    return json_build_object('role', 'student', 'school_id', r.school_id, 'username', r.username, 'must_change', r.must_change);
  end if;
  -- First sign-in: connect a student account by matching email
  select lower(email) into em from auth.users where id = uid and email_confirmed_at is not null;
  if em is null then return json_build_object('role', null); end if;
  update va_students set user_id = uid
   where id = (select id from va_students where user_id is null and lower(email) = em and active order by created_at limit 1)
  returning id, school_id into r;
  if found then return json_build_object('role', 'student', 'school_id', r.school_id); end if;
  return json_build_object('role', null);
end $$;

-- Students and staff mark a new password as chosen; also clears a lock (for "Forgot password")
create or replace function public.va_password_changed() returns void
language sql security definer set search_path = public as $$
  update va_staff set must_change = false, failed_attempts = 0, locked_at = null where user_id = auth.uid();
  update va_students set must_change = false, failed_attempts = 0, locked_at = null where user_id = auth.uid();
$$;

-- Only the owner sets up schools now
revoke execute on function public.va_create_school(text, text) from public, anon, authenticated;

-- ---------- Time clock: stops when the school is turned off ----------

create or replace function public.va__station(p_token uuid) returns va_stations
language plpgsql security definer set search_path = public as $$
declare st va_stations;
begin
  select s.* into st from va_station_sessions x join va_stations s on s.id = x.station_id join va_schools c on c.id = s.school_id
   where x.token = p_token and s.active and c.active;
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
  select * into sc from va_schools where id = st.school_id;
  if not sc.active then raise exception 'This school''s Vono Academy account is turned off'; end if;
  insert into va_station_sessions (station_id) values (st.id) returning token into tok;
  update va_stations set last_used = now() where id = st.id;
  return json_build_object('token', tok, 'school_id', sc.id, 'school_name', sc.name, 'timezone', sc.timezone, 'username', st.username);
end $$;

-- ---------- Lock after wrong passwords (used only by the va-auth function) ----------

-- Finds a login by username or email
create or replace function public.va_auth_lookup(p_login text) returns json
language plpgsql stable security definer set search_path = public, auth as $$
declare x text := lower(trim(coalesce(p_login, ''))); uid uuid; em text; s record; c record;
begin
  if x = '' then return null; end if;
  if position('@' in x) > 0 then
    select id, email into uid, em from auth.users where lower(email) = x limit 1;
    if uid is null then return null; end if;
  else
    select user_id into uid from va_staff where lower(username) = x;
    if uid is null then select user_id into uid from va_students where lower(username) = x and user_id is not null; end if;
    if uid is null then return null; end if;
    select email into em from auth.users where id = uid;
  end if;
  select st.*, sc.active as school_on, sc.lock_after into s from va_staff st join va_schools sc on sc.id = st.school_id where st.user_id = uid;
  if found then
    return json_build_object('email', em, 'user_id', uid, 'kind', 'staff', 'is_director', s.role = 'director', 'active', s.active,
      'school_on', s.school_on, 'locked', s.locked_at is not null, 'lock_after', s.lock_after);
  end if;
  select st.*, sc.active as school_on, sc.lock_after into s from va_students st join va_schools sc on sc.id = st.school_id where st.user_id = uid limit 1;
  if found then
    return json_build_object('email', em, 'user_id', uid, 'kind', 'student', 'active', true,
      'school_on', s.school_on, 'locked', s.locked_at is not null, 'lock_after', s.lock_after);
  end if;
  -- The owner, or an account not connected to a school yet: no lockout
  return json_build_object('email', em, 'user_id', uid, 'kind', null);
end $$;

-- A wrong password: count it, lock at the school's limit. Returns tries left (0 = locked now).
create or replace function public.va_auth_failed(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int; lim int;
begin
  update va_staff set failed_attempts = failed_attempts + 1 where user_id = p_user returning failed_attempts, (select lock_after from va_schools where id = school_id) into n, lim;
  if n is null then
    update va_students set failed_attempts = failed_attempts + 1 where user_id = p_user returning failed_attempts, (select lock_after from va_schools where id = school_id) into n, lim;
  end if;
  if n is null then return null; end if;
  if n >= lim then
    update va_staff set locked_at = now() where user_id = p_user and locked_at is null;
    update va_students set locked_at = now() where user_id = p_user and locked_at is null;
    return 0;
  end if;
  return lim - n;
end $$;

create or replace function public.va_auth_ok(p_user uuid) returns void
language sql security definer set search_path = public as $$
  update va_staff set failed_attempts = 0 where user_id = p_user and locked_at is null;
  update va_students set failed_attempts = 0 where user_id = p_user and locked_at is null;
$$;

-- ---------- Unlocking and resetting (Staff page, student page, owner dashboard) ----------

create or replace function public.va_unlock_login(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  select user_id, school_id into t from va_staff where user_id = p_user;
  if found then
    if not (public.va_is_owner() or (t.school_id = public.va_my_school() and public.va_can('staff'))) then
      raise exception 'Your login doesn''t allow unlocking staff logins';
    end if;
    update va_staff set failed_attempts = 0, locked_at = null where user_id = p_user;
    return;
  end if;
  select user_id, school_id into t from va_students where user_id = p_user limit 1;
  if found then
    if not (t.school_id = public.va_my_school() and public.va_can('students_edit')) then
      raise exception 'Your login doesn''t allow unlocking students';
    end if;
    update va_students set failed_attempts = 0, locked_at = null where user_id = p_user;
    return;
  end if;
  raise exception 'Login not found';
end $$;

-- How many logins are locked at my school (for the dashboard)
create or replace function public.va_locked_count() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_is_staff() then json_build_object(
    'staff', (select count(*) from va_staff where school_id = public.va_my_school() and locked_at is not null),
    'students', (select count(*) from va_students where school_id = public.va_my_school() and locked_at is not null)) end;
$$;

-- Used by va-auth: may this caller reset this staff login's password?
create or replace function public.va_staff_target_ok(p_caller uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff t where t.user_id = p_target
                   and (t.school_id = public.va_admin_school(p_caller) or exists (select 1 from va_owners where user_id = p_caller)));
$$;

create or replace function public.va_staff_set_must_change(p_caller uuid, p_target uuid, p_must boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_staff_target_ok(p_caller, p_target) then raise exception 'Login not found'; end if;
  update va_staff set must_change = coalesce(p_must, true), failed_attempts = 0, locked_at = null where user_id = p_target;
end $$;

-- Used by va-auth: the student's account, if this caller may reset it
create or replace function public.va_student_target(p_caller uuid, p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select s.user_id from va_students s
   where s.id = p_student and s.user_id is not null
     and exists (select 1 from va_staff c join va_schools sc on sc.id = c.school_id
                  where c.user_id = p_caller and c.active and sc.active and c.school_id = s.school_id
                    and 'students_edit' = any(public.va_perms_of(p_caller)));
$$;

create or replace function public.va_student_after_reset(p_student uuid, p_must boolean) returns void
language sql security definer set search_path = public as $$
  update va_students set must_change = coalesce(p_must, true), failed_attempts = 0, locked_at = null where id = p_student;
$$;

-- ---------- Support view (the school's side) ----------

create or replace function public.va_support_allow(p_reason text, p_days int) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va_my_school();
begin
  if not public.va_can('staff') or public.va_is_owner() then raise exception 'Your login doesn''t allow turning on support access'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say what you need help with'; end if;
  if p_days not in (1, 2, 7) then raise exception 'Choose 1 day, 2 days or 1 week'; end if;
  update va_support_grants set ended_early_at = now() where school_id = sid and ended_early_at is null and ends_at > now();
  insert into va_support_grants (school_id, reason, granted_by, granted_by_name, ends_at)
  values (sid, trim(p_reason), auth.uid(), (select coalesce(name, username) from va_staff where user_id = auth.uid()), now() + make_interval(days => p_days));
end $$;

create or replace function public.va_support_end() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_can('staff') or public.va_is_owner() then raise exception 'Your login doesn''t allow changing support access'; end if;
  update va_support_grants set ended_early_at = now() where school_id = public.va_my_school() and ended_early_at is null and ends_at > now();
end $$;

create or replace function public.va_support_status() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_can('staff') then json_build_object(
    'current', (select json_build_object('reason', reason, 'by', granted_by_name, 'ends_at', ends_at) from va_support_grants
                 where school_id = public.va_my_school() and ended_early_at is null and ends_at > now() order by granted_at desc limit 1),
    'history', coalesce((select json_agg(x order by x.at desc) from (
        (select at, what from va_support_log where school_id = public.va_my_school() order by at desc limit 30)
        union all
        (select granted_at, 'Support turned on by ' || coalesce(granted_by_name, 'staff') || ' (' || reason || ')' from va_support_grants where school_id = public.va_my_school() order by granted_at desc limit 10)
      ) x), '[]'::json)) end;
$$;

-- ---------- The owner dashboard ----------

create or replace function public.va__require_owner() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.va_is_owner() then raise exception 'Only the Vono Academy owner can do this'; end if;
end $$;

create or replace function public.va_owner_schools() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  return coalesce((select json_agg(x order by x.name) from (
    select c.id, c.name, c.short_name, c.street, c.city, c.state, c.zip, c.timezone, c.active, c.created_at,
      (select count(*) from va_students s where s.school_id = c.id and s.active) as students,
      (select count(*) from va_students s where s.school_id = c.id and not s.active) as inactive_students,
      (select count(*) from va_staff s where s.school_id = c.id and s.active) as staff,
      (select count(*) from va_staff s where s.school_id = c.id and not s.active) as staff_off,
      (select count(*) from va_classes k where k.school_id = c.id) as classes,
      greatest((select max(last_sign_in) from va_staff s where s.school_id = c.id),
               (select max(in_at) from va_punches p where p.school_id = c.id)) as last_activity,
      (select json_build_object('reason', g.reason, 'by', g.granted_by_name, 'ends_at', g.ends_at) from va_support_grants g
        where g.school_id = c.id and g.ended_early_at is null and g.ends_at > now() order by g.granted_at desc limit 1) as support,
      (select json_agg(json_build_object('user_id', s.user_id, 'name', s.name, 'username', s.username, 'last_sign_in', s.last_sign_in,
              'locked', s.locked_at is not null, 'locked_at', s.locked_at, 'must_change', s.must_change, 'active', s.active) order by s.created_at)
         from va_staff s where s.school_id = c.id and s.role = 'director') as admins,
      to_json(n) as notes
    from va_schools c left join va_school_notes n on n.school_id = c.id) x), '[]'::json);
end $$;

create or replace function public.va_owner_update_school(p_school uuid, p_name text, p_short text, p_street text, p_city text, p_state text, p_zip text, p_tz text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the school name'; end if;
  update va_schools set name = trim(p_name), short_name = nullif(lower(trim(coalesce(p_short, ''))), ''), street = nullif(trim(coalesce(p_street, '')), ''),
    city = nullif(trim(coalesce(p_city, '')), ''), state = nullif(upper(trim(coalesce(p_state, ''))), ''), zip = nullif(trim(coalesce(p_zip, '')), ''),
    timezone = coalesce(nullif(p_tz, ''), timezone)
   where id = p_school;
end $$;

create or replace function public.va_owner_set_school_active(p_school uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  update va_schools set active = p_active where id = p_school;
  if not p_active then
    delete from va_station_sessions where station_id in (select id from va_stations where school_id = p_school);
  end if;
end $$;

create or replace function public.va_owner_save_notes(p_school uuid, p_contact text, p_phone text, p_plan text, p_start text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  insert into va_school_notes (school_id, contact, phone, plan, start_date, notes, updated_at)
  values (p_school, p_contact, p_phone, p_plan, p_start, p_notes, now())
  on conflict (school_id) do update set contact = excluded.contact, phone = excluded.phone, plan = excluded.plan,
    start_date = excluded.start_date, notes = excluded.notes, updated_at = now();
end $$;

-- Start or stop looking at a school's screens (only while the school allows it)
create or replace function public.va_owner_view_school(p_school uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  if p_school is not null and not public.va__support_active(p_school) then
    raise exception 'This school hasn''t turned on support access, or it has run out';
  end if;
  update va_owners set viewing_school = p_school where user_id = auth.uid();
  if p_school is not null then insert into va_support_log (school_id, what) values (p_school, 'Vono support started looking'); end if;
end $$;

-- Every page the owner opens during support view is listed for the school
create or replace function public.va_support_log_page(p_what text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := public.va__owner_viewing();
begin
  if v is null then return; end if;
  insert into va_support_log (school_id, what) values (v, 'Vono support opened ' || left(coalesce(p_what, 'a page'), 200));
end $$;

-- Used only by va-auth when the owner sets up a school
create or replace function public.va_owner_check(p_caller uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_owners where user_id = p_caller);
$$;

create or replace function public.va_owner_insert_school(p_caller uuid, p_name text, p_short text, p_street text, p_city text, p_state text, p_zip text, p_tz text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if not public.va_owner_check(p_caller) then raise exception 'Only the Vono Academy owner can set up schools'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the school name'; end if;
  insert into va_schools (name, short_name, street, city, state, zip, timezone)
  values (trim(p_name), nullif(lower(trim(coalesce(p_short, ''))), ''), nullif(trim(coalesce(p_street, '')), ''), nullif(trim(coalesce(p_city, '')), ''),
          nullif(upper(trim(coalesce(p_state, ''))), ''), nullif(trim(coalesce(p_zip, '')), ''), coalesce(nullif(p_tz, ''), 'America/New_York'))
  returning id into sid;
  return sid;
end $$;

create or replace function public.va_owner_insert_admin(p_caller uuid, p_school uuid, p_user uuid, p_name text, p_username text, p_must_change boolean) returns void
language plpgsql security definer set search_path = public as $$
declare u text := public.va__username_ok(p_username);
begin
  if not public.va_owner_check(p_caller) then raise exception 'Only the Vono Academy owner can set up schools'; end if;
  if public.va__username_taken(u, null) then raise exception 'That username is taken. Try another.'; end if;
  insert into va_staff (user_id, school_id, role, name, username, perms, must_change)
  values (p_user, p_school, 'director', nullif(trim(coalesce(p_name, '')), ''), u, '{}', coalesce(p_must_change, true));
end $$;

create or replace function public.va_owner_drop_school(p_caller uuid, p_school uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- Only used to undo a school setup that failed halfway (no students or records yet)
  if not public.va_owner_check(p_caller) then return; end if;
  if exists (select 1 from va_students where school_id = p_school) or exists (select 1 from va_staff where school_id = p_school) then return; end if;
  delete from va_schools where id = p_school;
end $$;

-- Staff list now shows locked logins
create or replace function public.va_staff_list() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_can('staff') then coalesce((
    select json_agg(json_build_object('user_id', user_id, 'name', name, 'username', username, 'role', role,
      'perms', public.va__perms_raw(user_id), 'active', active, 'must_change', must_change, 'last_sign_in', last_sign_in,
      'locked', locked_at is not null, 'locked_at', locked_at) order by created_at)
      from va_staff where school_id = public.va_my_school()), '[]'::json) end;
$$;
revoke execute on function public.va_staff_list() from public, anon;
grant execute on function public.va_staff_list() to authenticated;

-- ---------- Permissions on functions ----------
revoke execute on function public.va_is_owner() from public, anon;
grant execute on function public.va_is_owner() to authenticated;
revoke execute on function public.va__support_active(uuid) from public, anon, authenticated;
revoke execute on function public.va__owner_viewing() from public, anon, authenticated;
revoke execute on function public.va__require_owner() from public, anon, authenticated;
revoke execute on function public.va__station(uuid) from public, anon, authenticated;
revoke execute on function public.va_station_login(text, text) from public;
grant execute on function public.va_station_login(text, text) to anon, authenticated;
revoke execute on function public.va_my_school() from public, anon;
grant execute on function public.va_my_school() to authenticated;
revoke execute on function public.va_is_staff() from public, anon;
grant execute on function public.va_is_staff() to authenticated;
revoke execute on function public.va_perms_of(uuid) from public, anon;
grant execute on function public.va_perms_of(uuid) to authenticated;
revoke execute on function public.va_link_account() from public, anon;
grant execute on function public.va_link_account() to authenticated;
revoke execute on function public.va_password_changed() from public, anon;
grant execute on function public.va_password_changed() to authenticated;
revoke execute on function public.va_unlock_login(uuid) from public, anon;
grant execute on function public.va_unlock_login(uuid) to authenticated;
revoke execute on function public.va_locked_count() from public, anon;
grant execute on function public.va_locked_count() to authenticated;
revoke execute on function public.va_support_allow(text, int) from public, anon;
grant execute on function public.va_support_allow(text, int) to authenticated;
revoke execute on function public.va_support_end() from public, anon;
grant execute on function public.va_support_end() to authenticated;
revoke execute on function public.va_support_status() from public, anon;
grant execute on function public.va_support_status() to authenticated;
revoke execute on function public.va_owner_schools() from public, anon;
grant execute on function public.va_owner_schools() to authenticated;
revoke execute on function public.va_owner_update_school(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.va_owner_update_school(uuid, text, text, text, text, text, text, text) to authenticated;
revoke execute on function public.va_owner_set_school_active(uuid, boolean) from public, anon;
grant execute on function public.va_owner_set_school_active(uuid, boolean) to authenticated;
revoke execute on function public.va_owner_save_notes(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.va_owner_save_notes(uuid, text, text, text, text, text) to authenticated;
revoke execute on function public.va_owner_view_school(uuid) from public, anon;
grant execute on function public.va_owner_view_school(uuid) to authenticated;
revoke execute on function public.va_support_log_page(text) from public, anon;
grant execute on function public.va_support_log_page(text) to authenticated;
-- Server only (the va-auth function)
revoke execute on function public.va_auth_lookup(text) from public, anon, authenticated;
grant execute on function public.va_auth_lookup(text) to service_role;
revoke execute on function public.va_auth_failed(uuid) from public, anon, authenticated;
grant execute on function public.va_auth_failed(uuid) to service_role;
revoke execute on function public.va_auth_ok(uuid) from public, anon, authenticated;
grant execute on function public.va_auth_ok(uuid) to service_role;
revoke execute on function public.va_staff_target_ok(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_staff_target_ok(uuid, uuid) to service_role;
revoke execute on function public.va_staff_set_must_change(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.va_staff_set_must_change(uuid, uuid, boolean) to service_role;
revoke execute on function public.va_student_target(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_student_target(uuid, uuid) to service_role;
revoke execute on function public.va_student_after_reset(uuid, boolean) from public, anon, authenticated;
grant execute on function public.va_student_after_reset(uuid, boolean) to service_role;
revoke execute on function public.va_owner_check(uuid) from public, anon, authenticated;
grant execute on function public.va_owner_check(uuid) to service_role;
revoke execute on function public.va_owner_insert_school(uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.va_owner_insert_school(uuid, text, text, text, text, text, text, text) to service_role;
revoke execute on function public.va_owner_insert_admin(uuid, uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.va_owner_insert_admin(uuid, uuid, uuid, text, text, boolean) to service_role;
revoke execute on function public.va_owner_drop_school(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_owner_drop_school(uuid, uuid) to service_role;
-- The old username-only lookup is replaced by va_auth_lookup
revoke execute on function public.va_auth_email(text) from public, anon, authenticated, service_role;

-- =====================================================================

alter table public.va_owners add column if not exists username text;
create unique index if not exists va_owners_username on public.va_owners (lower(username)) where username is not null;

create or replace function public.va__username_taken(u text, except_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff where lower(username) = lower(u) and user_id is distinct from except_user)
      or exists (select 1 from va_students where lower(username) = lower(u) and user_id is distinct from except_user)
      or exists (select 1 from va_stations where lower(username) = lower(u))
      or exists (select 1 from va_owners where lower(username) = lower(u) and user_id is distinct from except_user);
$$;

create or replace function public.va_set_my_username(p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare u text := public.va__username_ok(p_username);
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if public.va__username_taken(u, auth.uid()) then raise exception 'That username is taken. Try another.'; end if;
  update va_owners set username = u where user_id = auth.uid();
  if found then return u; end if;
  update va_students set username = u where user_id = auth.uid();
  if not found then raise exception 'Staff usernames are set on the Staff page'; end if;
  return u;
end $$;

create or replace function public.va_auth_lookup(p_login text) returns json
language plpgsql stable security definer set search_path = public, auth as $$
declare x text := lower(trim(coalesce(p_login, ''))); uid uuid; em text; s record; c record;
begin
  if x = '' then return null; end if;
  if position('@' in x) > 0 then
    select id, email into uid, em from auth.users where lower(email) = x limit 1;
    if uid is null then return null; end if;
  else
    select user_id into uid from va_staff where lower(username) = x;
    if uid is null then select user_id into uid from va_students where lower(username) = x and user_id is not null; end if;
    if uid is null then select user_id into uid from va_owners where lower(username) = x; end if;
    if uid is null then return null; end if;
    select email into em from auth.users where id = uid;
  end if;
  select st.*, sc.active as school_on, sc.lock_after into s from va_staff st join va_schools sc on sc.id = st.school_id where st.user_id = uid;
  if found then
    return json_build_object('email', em, 'user_id', uid, 'kind', 'staff', 'is_director', s.role = 'director', 'active', s.active,
      'school_on', s.school_on, 'locked', s.locked_at is not null, 'lock_after', s.lock_after);
  end if;
  select st.*, sc.active as school_on, sc.lock_after into s from va_students st join va_schools sc on sc.id = st.school_id where st.user_id = uid limit 1;
  if found then
    return json_build_object('email', em, 'user_id', uid, 'kind', 'student', 'active', true,
      'school_on', s.school_on, 'locked', s.locked_at is not null, 'lock_after', s.lock_after);
  end if;
  -- The owner, or an account not connected to a school yet: no lockout
  return json_build_object('email', em, 'user_id', uid, 'kind', null);
end $$;

create or replace function public.va_link_account() returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r record; em text; v uuid;
begin
  if uid is null then return json_build_object('role', null); end if;
  if exists (select 1 from va_owners where user_id = uid) then
    v := public.va__owner_viewing();
    return json_build_object('role', 'owner', 'name', (select name from va_owners where user_id = uid), 'username', (select username from va_owners where user_id = uid), 'viewing', v,
      'viewing_name', (select name from va_schools where id = v),
      'perms', case when v is null then '{}'::text[] else array['dashboard','students_view','flags_view'] end);
  end if;
  select s.*, c.active as school_on into r from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if not r.active then return json_build_object('role', null, 'inactive', true); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true, 'is_director', r.role = 'director'); end if;
    update va_staff set last_sign_in = now() where user_id = uid;
    return json_build_object('role', r.role, 'school_id', r.school_id, 'name', r.name, 'username', r.username,
      'must_change', r.must_change, 'perms', public.va_perms_of(uid));
  end if;
  select s.id, s.school_id, s.username, s.locked_at, s.must_change, c.active as school_on into r
    from va_students s join va_schools c on c.id = s.school_id where s.user_id = uid limit 1;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true); end if;
    return json_build_object('role', 'student', 'school_id', r.school_id, 'username', r.username, 'must_change', r.must_change);
  end if;
  -- First sign-in: connect a student account by matching email
  select lower(email) into em from auth.users where id = uid and email_confirmed_at is not null;
  if em is null then return json_build_object('role', null); end if;
  update va_students set user_id = uid
   where id = (select id from va_students where user_id is null and lower(email) = em and active order by created_at limit 1)
  returning id, school_id into r;
  if found then return json_build_object('role', 'student', 'school_id', r.school_id); end if;
  return json_build_object('role', null);
end $$;

revoke execute on function public.va__username_taken(text, uuid) from public, anon, authenticated;
revoke execute on function public.va_set_my_username(text) from public, anon;
grant execute on function public.va_set_my_username(text) to authenticated;
revoke execute on function public.va_auth_lookup(text) from public, anon, authenticated;
grant execute on function public.va_auth_lookup(text) to service_role;
revoke execute on function public.va_link_account() from public, anon;
grant execute on function public.va_link_account() to authenticated;

-- =====================================================================
-- Delete time entries, class moves, student statuses
alter table public.va_students add column if not exists status text not null default 'enrolled';
alter table public.va_students add column if not exists status_date date;
alter table public.va_students add column if not exists status_note text;
alter table public.va_students drop constraint if exists va_students_status_ck;
alter table public.va_students add constraint va_students_status_ck check (status in ('enrolled','graduated','dropped','withdrew','transferred','leave'));

-- Students marked inactive before statuses existed
update public.va_students set status = 'withdrew', status_date = coalesce(status_date, current_date), status_note = coalesce(status_note, 'Marked inactive before statuses existed')
 where not active and status = 'enrolled';

-- Days a student is out: a leave of absence, or after leaving the school. No hours expected and no absences.
create table if not exists public.va_student_pauses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  kind text not null,
  start_date date not null,
  end_date date,
  note text,
  created_by_name text,
  created_at timestamptz not null default now()
);
alter table public.va_student_pauses enable row level security;
drop policy if exists pauses_read on public.va_student_pauses;
create policy pauses_read on public.va_student_pauses for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
      or student_id in (select id from public.va_students where user_id = auth.uid()));

-- A plain list of changes to a student (class moves, status changes, deleted time entries)
create table if not exists public.va_student_log (
  id bigserial primary key,
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  at timestamptz not null default now(),
  by_name text,
  what text not null
);
alter table public.va_student_log enable row level security;
drop policy if exists slog_read on public.va_student_log;
create policy slog_read on public.va_student_log for select to authenticated
  using (school_id = public.va_my_school() and public.va_is_staff());

create or replace function public.va__my_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(name, username) from va_staff where user_id = auth.uid()),
                  (select 'Vono support' from va_owners where user_id = auth.uid()), 'staff');
$$;

-- Graduates can sign in for 30 days; dropped, withdrew and transferred can't sign in
create or replace function public.va__student_closed(p_status text, p_date date) returns boolean
language sql immutable as $$
  select p_status in ('dropped','withdrew','transferred') or (p_status = 'graduated' and current_date > coalesce(p_date, current_date) + 30);
$$;

create or replace function public.va_my_school() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.school_id from va_staff s join va_schools c on c.id = s.school_id where s.user_id = auth.uid() and s.active and c.active),
    (select s.school_id from va_students s join va_schools c on c.id = s.school_id where s.user_id = auth.uid() and c.active and not public.va__student_closed(s.status, s.status_date) limit 1),
    public.va__owner_viewing());
$$;

create or replace function public.va_link_account() returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r record; em text; v uuid;
begin
  if uid is null then return json_build_object('role', null); end if;
  if exists (select 1 from va_owners where user_id = uid) then
    v := public.va__owner_viewing();
    return json_build_object('role', 'owner', 'name', (select name from va_owners where user_id = uid), 'username', (select username from va_owners where user_id = uid), 'viewing', v,
      'viewing_name', (select name from va_schools where id = v),
      'perms', case when v is null then '{}'::text[] else array['dashboard','students_view','flags_view'] end);
  end if;
  select s.*, c.active as school_on into r from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if not r.active then return json_build_object('role', null, 'inactive', true); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true, 'is_director', r.role = 'director'); end if;
    update va_staff set last_sign_in = now() where user_id = uid;
    return json_build_object('role', r.role, 'school_id', r.school_id, 'name', r.name, 'username', r.username,
      'must_change', r.must_change, 'perms', public.va_perms_of(uid));
  end if;
  select s.id, s.school_id, s.username, s.locked_at, s.must_change, s.status, s.status_date, c.active as school_on into r
    from va_students s join va_schools c on c.id = s.school_id where s.user_id = uid limit 1;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if public.va__student_closed(r.status, r.status_date) then return json_build_object('role', null, 'closed', true, 'graduated', r.status = 'graduated'); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true); end if;
    return json_build_object('role', 'student', 'school_id', r.school_id, 'username', r.username, 'must_change', r.must_change);
  end if;
  -- First sign-in: connect a student account by matching email
  select lower(email) into em from auth.users where id = uid and email_confirmed_at is not null;
  if em is null then return json_build_object('role', null); end if;
  update va_students set user_id = uid
   where id = (select id from va_students where user_id is null and lower(email) = em and active order by created_at limit 1)
  returning id, school_id into r;
  if found then return json_build_object('role', 'student', 'school_id', r.school_id); end if;
  return json_build_object('role', null);
end $$;

-- Class moves go in the student's change list
create or replace function public.va__log_class_move() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.class_id is distinct from old.class_id then
    insert into va_student_log (school_id, student_id, by_name, what)
    values (new.school_id, new.id, public.va__my_name(),
      'Moved from ' || coalesce((select name from va_classes where id = old.class_id), 'no class') || ' to ' || coalesce((select name from va_classes where id = new.class_id), 'no class'));
  end if;
  return new;
end $$;
drop trigger if exists va_students_class_move on public.va_students;
create trigger va_students_class_move after update of class_id on public.va_students
  for each row execute function public.va__log_class_move();

-- Delete a time entry completely (one line stays in the change list)
create or replace function public.va_delete_punch(p_punch uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p record; tz text;
begin
  if not public.va_can('time_fix') then raise exception 'Your login doesn''t allow deleting time records'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter a reason'; end if;
  select * into p from va_punches where id = p_punch and school_id = public.va_my_school();
  if not found then raise exception 'Time entry not found'; end if;
  select timezone into tz from va_schools where id = p.school_id;
  delete from va_punches where id = p_punch;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (p.school_id, p.student_id, public.va__my_name(),
    'Time entry deleted: ' || to_char(p.in_at at time zone tz, 'Dy Mon FMDD, FMHH12:MI AM') ||
    coalesce(' to ' || to_char(p.out_at at time zone tz, 'FMHH12:MI AM'), ' (no clock-out)') || ' · ' || trim(p_reason));
end $$;

-- Graduate, drop, withdraw, transfer, leave of absence, return, re-enroll
create or replace function public.va_student_set_status(p_student uuid, p_status text, p_date date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare s record; d date := coalesce(p_date, current_date); lbl text;
begin
  if not public.va_can('students_inactive') then raise exception 'Your login doesn''t allow changing a student''s status'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if p_status not in ('enrolled','graduated','dropped','withdrew','transferred','leave') then raise exception 'Unknown status'; end if;
  if p_status = s.status then raise exception 'The student already has that status'; end if;
  if s.status_date is not null and d < s.status_date then raise exception 'The date can''t be before %', to_char(s.status_date, 'Mon FMDD, YYYY'); end if;
  -- Close the open pause (the last day out is the day before)
  update va_student_pauses set end_date = d - 1 where student_id = s.id and end_date is null;
  delete from va_student_pauses where student_id = s.id and end_date < start_date;
  if p_status = 'enrolled' then
    update va_students set status = 'enrolled', status_date = null, status_note = null, active = true where id = s.id;
    lbl := case when s.status = 'leave' then 'Returned from leave of absence' else 'Re-enrolled' end || ' on ' || to_char(d, 'Mon FMDD, YYYY');
  else
    insert into va_student_pauses (school_id, student_id, kind, start_date, note, created_by_name)
    values (s.school_id, s.id, case when p_status = 'leave' then 'leave' else 'left' end, d, nullif(trim(coalesce(p_note, '')), ''), public.va__my_name());
    update va_students set status = p_status, status_date = d, status_note = nullif(trim(coalesce(p_note, '')), ''), active = false where id = s.id;
    lbl := case p_status when 'graduated' then 'Graduated' when 'dropped' then 'Dropped' when 'withdrew' then 'Withdrew'
             when 'transferred' then 'Transferred' else 'Leave of absence started' end || ' on ' || to_char(d, 'Mon FMDD, YYYY');
  end if;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), lbl || coalesce(' · ' || nullif(trim(coalesce(p_note, '')), ''), ''));
end $$;

revoke execute on function public.va__my_name() from public, anon, authenticated;
revoke execute on function public.va__log_class_move() from public, anon, authenticated;
revoke execute on function public.va_delete_punch(uuid, text) from public, anon;
grant execute on function public.va_delete_punch(uuid, text) to authenticated;
revoke execute on function public.va_student_set_status(uuid, text, date, text) from public, anon;
grant execute on function public.va_student_set_status(uuid, text, date, text) to authenticated;
revoke execute on function public.va_my_school() from public, anon;
grant execute on function public.va_my_school() to authenticated;
revoke execute on function public.va_link_account() from public, anon;
grant execute on function public.va_link_account() to authenticated;
grant select on public.va_student_pauses, public.va_student_log to authenticated;

-- =====================================================================
-- Class history
create table if not exists public.va_class_moves (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  from_class_id uuid references public.va_classes(id) on delete set null,
  to_class_id uuid references public.va_classes(id) on delete set null,
  effective_date date not null,
  moved_by_name text,
  moved_at timestamptz not null default now()
);
create index if not exists va_class_moves_student on public.va_class_moves (student_id, effective_date);
alter table public.va_class_moves enable row level security;
drop policy if exists cmoves_read on public.va_class_moves;
create policy cmoves_read on public.va_class_moves for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
      or student_id in (select id from public.va_students where user_id = auth.uid()));
grant select on public.va_class_moves to authenticated;

-- Students can read the classes they were in before a move
drop policy if exists classes_read_moved on public.va_classes;
create policy classes_read_moved on public.va_classes for select to authenticated
  using (id in (select m.from_class_id from public.va_class_moves m join public.va_students s on s.id = m.student_id where s.user_id = auth.uid()));

-- The class a student was in on a given day
create or replace function public.va__class_on(p_student uuid, p_day date) returns uuid
language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from va_class_moves where student_id = p_student) then (select class_id from va_students where id = p_student)
    when exists (select 1 from va_class_moves where student_id = p_student and effective_date <= p_day)
      then (select to_class_id from va_class_moves where student_id = p_student and effective_date <= p_day order by effective_date desc, moved_at desc limit 1)
    else (select from_class_id from va_class_moves where student_id = p_student order by effective_date, moved_at limit 1)
  end;
$$;

-- Hours worked: the lunch rule comes from the class the student was in that day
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
    left join va_classes c on c.id = public.va__class_on(dd.student_id, dd.d)
   group by dd.student_id;
$$;

-- Every class change is recorded with the date it starts (today unless Change class gives a date)
create or replace function public.va__log_class_move() returns trigger
language plpgsql security definer set search_path = public as $$
declare d date := coalesce(nullif(current_setting('va.move_date', true), '')::date, current_date);
begin
  if new.class_id is distinct from old.class_id then
    insert into va_class_moves (school_id, student_id, from_class_id, to_class_id, effective_date, moved_by_name)
    values (new.school_id, new.id, old.class_id, new.class_id, d, public.va__my_name());
    insert into va_student_log (school_id, student_id, by_name, what)
    values (new.school_id, new.id, public.va__my_name(),
      'Moved from ' || coalesce((select name from va_classes where id = old.class_id), 'no class') || ' to ' ||
      coalesce((select name from va_classes where id = new.class_id), 'no class') || ' starting ' || to_char(d, 'Mon FMDD, YYYY'));
  end if;
  return new;
end $$;
drop trigger if exists va_students_class_move on public.va_students;
create trigger va_students_class_move after update of class_id on public.va_students
  for each row execute function public.va__log_class_move();

-- Change class, starting on a chosen date (can be in the past)
create or replace function public.va_change_class(p_student uuid, p_class uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare s record; d date := coalesce(p_date, current_date); last_move date;
begin
  if not public.va_can('students_edit') then raise exception 'Your login doesn''t allow changing a student''s class'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if p_class is null or not exists (select 1 from va_classes where id = p_class and school_id = s.school_id) then raise exception 'Choose a class'; end if;
  if p_class = s.class_id then raise exception 'The student is already in that class'; end if;
  if d > current_date then raise exception 'The start date can''t be in the future'; end if;
  if d < s.start_date then raise exception 'The start date can''t be before the student''s tracking start date (%)', to_char(s.start_date, 'Mon FMDD, YYYY'); end if;
  select max(effective_date) into last_move from va_class_moves where student_id = s.id;
  if last_move is not null and d < last_move then raise exception 'The start date can''t be before their last class change (%)', to_char(last_move, 'Mon FMDD, YYYY'); end if;
  perform set_config('va.move_date', d::text, true);
  update va_students set class_id = p_class where id = s.id;
  perform set_config('va.move_date', '', true);
end $$;

revoke execute on function public.va__class_on(uuid, date) from public, anon;
grant execute on function public.va__class_on(uuid, date) to authenticated;
revoke execute on function public.va__log_class_move() from public, anon, authenticated;
revoke execute on function public.va_change_class(uuid, uuid, date) from public, anon;
grant execute on function public.va_change_class(uuid, uuid, date) to authenticated;
revoke execute on function public.va_student_totals() from public, anon;
grant execute on function public.va_student_totals() to authenticated;

-- =====================================================================
-- Semesters

alter table public.va_schools add column if not exists semester_name text;

create table if not exists public.va_semesters (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  ended_by_name text,
  ended_at timestamptz not null default now()
);
create index if not exists va_semesters_school on public.va_semesters (school_id, start_date);
alter table public.va_semesters enable row level security;
drop policy if exists semesters_read on public.va_semesters;
create policy semesters_read on public.va_semesters for select to authenticated
  using (school_id = public.va_my_school());
grant select on public.va_semesters to authenticated;

create or replace function public.va_start_semester(p_name text, p_start date, p_end date) returns void
language plpgsql security definer set search_path = public as $$
declare sc record; old_end date;
begin
  if not public.va_can('settings') then raise exception 'Your login doesn''t allow changing school settings'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name for the new semester'; end if;
  if p_start is null or p_end is null then raise exception 'Enter the first and last day'; end if;
  if p_end <= p_start then raise exception 'The last day must be after the first day'; end if;
  select * into sc from va_schools where id = public.va_my_school();
  if sc.semester_start is not null then
    if p_start <= sc.semester_start then raise exception 'The new semester must start after the current one started (%)', to_char(sc.semester_start, 'Mon FMDD, YYYY'); end if;
    old_end := least(coalesce(sc.semester_end, p_start - 1), p_start - 1);
    insert into va_semesters (school_id, name, start_date, end_date, ended_by_name)
    values (sc.id, coalesce(nullif(trim(sc.semester_name), ''), 'Semester starting ' || to_char(sc.semester_start, 'Mon FMDD, YYYY')),
            sc.semester_start, old_end, public.va__my_name());
  end if;
  update va_schools set semester_name = trim(p_name), semester_start = p_start, semester_end = p_end where id = sc.id;
end $$;

revoke execute on function public.va_start_semester(text, date, date) from public, anon;
grant execute on function public.va_start_semester(text, date, date) to authenticated;

-- =====================================================================
-- Notices, excused absences, levels

-- ---------- School settings for notices ----------
alter table public.va_schools add column if not exists notice_settings jsonb not null default '{}'::jsonb;
alter table public.va_schools add column if not exists levels text[] not null default '{}';
alter table public.va_classes add column if not exists schedule text;
alter table public.va_classes drop constraint if exists va_classes_schedule_ck;
alter table public.va_classes add constraint va_classes_schedule_ck check (schedule is null or schedule in ('Full-Time','Part-Time'));
alter table public.va_students add column if not exists level text;
-- "Keep enrolled" on the over-the-limit prompt, for this semester
alter table public.va_students add column if not exists overlimit_kept_for date;
alter table public.va_students add column if not exists overlimit_kept_note text;

-- ---------- Access: two new things a login can be allowed to do ----------
create or replace function public.va_perms_of(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when s.role = 'director' then array['dashboard','students_view','students_edit','students_inactive','time_fix','online_credit','services_log','services_fix','flags_view','flags_review','clock','settings','services_setup','staff','notices_send','reports'] else s.perms end
    from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid and s.active and c.active;
$$;
create or replace function public.va__perms_raw(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when role = 'director' then array['dashboard','students_view','students_edit','students_inactive','time_fix','online_credit','services_log','services_fix','flags_view','flags_review','clock','settings','services_setup','staff','notices_send','reports'] else perms end from va_staff where user_id = uid;
$$;

-- ---------- Excused absences ----------
create table if not exists public.va_absence_excuses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  day date not null,
  note text not null,
  counts boolean not null default true,      -- false = doesn't count toward the absence limit
  by_name text,
  at timestamptz not null default now(),
  unique (student_id, day)
);
alter table public.va_absence_excuses enable row level security;
drop policy if exists excuses_read on public.va_absence_excuses;
create policy excuses_read on public.va_absence_excuses for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
      or student_id in (select id from public.va_students where user_id = auth.uid()));
grant select on public.va_absence_excuses to authenticated;

create or replace function public.va_excuse_absence(p_student uuid, p_day date, p_note text, p_counts boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not public.va_can('time_fix') then raise exception 'Your login doesn''t allow excusing absences'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Enter a note (for example: Doctor''s note)'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  insert into va_absence_excuses (school_id, student_id, day, note, counts, by_name)
  values (s.school_id, s.id, p_day, trim(p_note), coalesce(p_counts, true), public.va__my_name())
  on conflict (student_id, day) do update set note = excluded.note, counts = excluded.counts, by_name = excluded.by_name, at = now();
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), 'Absence on ' || to_char(p_day, 'Mon FMDD, YYYY') || ' marked excused' ||
    case when coalesce(p_counts, true) then '' else ' (doesn''t count toward the limit)' end || ' · ' || trim(p_note));
end $$;

create or replace function public.va_unexcuse_absence(p_student uuid, p_day date) returns void
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not public.va_can('time_fix') then raise exception 'Your login doesn''t allow excusing absences'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  delete from va_absence_excuses where student_id = s.id and day = p_day;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), 'Absence on ' || to_char(p_day, 'Mon FMDD, YYYY') || ' no longer excused');
end $$;

-- ---------- Notices ----------
create table if not exists public.va_notices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  kind text not null check (kind in ('writeup','progress','checkin','attendance','dismissal','midterm')),
  title text not null,
  data jsonb not null default '{}'::jsonb,     -- what the notice says, saved as it was sent
  must_ack text not null default 'none' check (must_ack in ('none','read','sign')),
  send_email boolean not null default false,
  dedupe_key text,                             -- stops the same automatic notice being made twice
  created_by_name text,
  created_at timestamptz not null default now(),
  emailed_at timestamptz,
  email_error text,
  email_tries int not null default 0,
  read_at timestamptz,
  signed_name text,
  signed_at timestamptz
);
create unique index if not exists va_notices_dedupe on public.va_notices (student_id, dedupe_key) where dedupe_key is not null;
create index if not exists va_notices_student on public.va_notices (student_id, created_at desc);
alter table public.va_notices enable row level security;
drop policy if exists notices_read on public.va_notices;
create policy notices_read on public.va_notices for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
      or student_id in (select id from public.va_students where user_id = auth.uid()));
grant select on public.va_notices to authenticated;

-- Staff send a write-up, progress report or dismissal letter. Returns the new notice's id.
create or replace function public.va_create_notice(p_student uuid, p_kind text, p_title text, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare s record; nid uuid; ack text; mail boolean;
begin
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if p_kind in ('writeup','progress') and not public.va_can('notices_send') then raise exception 'Your login doesn''t allow sending notices'; end if;
  if p_kind = 'dismissal' and not public.va_can('students_inactive') then raise exception 'Your login doesn''t allow sending a dismissal letter'; end if;
  if p_kind not in ('writeup','progress','dismissal') then raise exception 'That kind of notice is sent automatically'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Enter a title'; end if;
  ack := case p_kind when 'writeup' then 'read' else 'none' end;
  mail := p_kind in ('writeup','dismissal');
  insert into va_notices (school_id, student_id, kind, title, data, must_ack, send_email, created_by_name)
  values (s.school_id, s.id, p_kind, trim(p_title), coalesce(p_data, '{}'::jsonb), ack, mail, public.va__my_name())
  returning id into nid;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), case p_kind when 'writeup' then 'Write-up sent: ' when 'progress' then 'Progress report sent: ' else 'Dismissal letter sent: ' end || trim(p_title));
  return nid;
end $$;

-- A student reads or signs their own notice
create or replace function public.va_ack_notice(p_notice uuid, p_signed_name text) returns void
language plpgsql security definer set search_path = public as $$
declare n record;
begin
  select n2.* into n from va_notices n2 join va_students s on s.id = n2.student_id where n2.id = p_notice and s.user_id = auth.uid();
  if not found then raise exception 'Notice not found'; end if;
  if n.must_ack = 'sign' and n.signed_at is null then
    if coalesce(trim(p_signed_name), '') = '' then raise exception 'Type your full name to sign'; end if;
    update va_notices set signed_name = trim(p_signed_name), signed_at = now(), read_at = coalesce(read_at, now()) where id = n.id;
  else
    update va_notices set read_at = coalesce(read_at, now()) where id = n.id;
  end if;
end $$;

-- Over the absence limit: "Keep enrolled" for this semester, with a note
create or replace function public.va_keep_enrolled(p_student uuid, p_for date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not public.va_can('students_inactive') then raise exception 'Your login doesn''t allow this'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Enter a reason'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  update va_students set overlimit_kept_for = p_for, overlimit_kept_note = trim(p_note) where id = s.id;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), 'Kept enrolled while over the absence limit · ' || trim(p_note));
end $$;

-- Program level for a student (for example Level I-IV)
create or replace function public.va_set_level(p_student uuid, p_level text) returns void
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not public.va_can('students_edit') then raise exception 'Your login doesn''t allow editing students'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if p_level is not null and not (p_level = any((select levels from va_schools where id = s.school_id))) then raise exception 'Unknown level'; end if;
  if p_level is distinct from s.level then
    update va_students set level = p_level where id = s.id;
    insert into va_student_log (school_id, student_id, by_name, what)
    values (s.school_id, s.id, public.va__my_name(), 'Level changed from ' || coalesce(s.level, 'none') || ' to ' || coalesce(p_level, 'none'));
  end if;
end $$;

-- Starting a semester can move every enrolled student up one level
create or replace function public.va_start_semester(p_name text, p_start date, p_end date, p_move_up boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare sc record; old_end date;
begin
  if not public.va_can('settings') then raise exception 'Your login doesn''t allow changing school settings'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name for the new semester'; end if;
  if p_start is null or p_end is null then raise exception 'Enter the first and last day'; end if;
  if p_end <= p_start then raise exception 'The last day must be after the first day'; end if;
  select * into sc from va_schools where id = public.va_my_school();
  if sc.semester_start is not null then
    if p_start <= sc.semester_start then raise exception 'The new semester must start after the current one started (%)', to_char(sc.semester_start, 'Mon FMDD, YYYY'); end if;
    old_end := least(coalesce(sc.semester_end, p_start - 1), p_start - 1);
    insert into va_semesters (school_id, name, start_date, end_date, ended_by_name)
    values (sc.id, coalesce(nullif(trim(sc.semester_name), ''), 'Semester starting ' || to_char(sc.semester_start, 'Mon FMDD, YYYY')),
            sc.semester_start, old_end, public.va__my_name());
  end if;
  update va_schools set semester_name = trim(p_name), semester_start = p_start, semester_end = p_end where id = sc.id;
  if coalesce(p_move_up, false) then
    update va_students st set level = sc.levels[array_position(sc.levels, st.level) + 1]
     where st.school_id = sc.id and st.status = 'enrolled' and st.level is not null
       and array_position(sc.levels, st.level) is not null and array_position(sc.levels, st.level) < array_length(sc.levels, 1);
  end if;
end $$;
drop function if exists public.va_start_semester(text, date, date);

-- ---------- Used only by the va-notify function on the server ----------

-- Everything the scheduler needs to decide on check-ins and Attendance Reporting Notices
create or replace function public.va_notify_snapshot() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
    'school', to_json(sc),
    'classes', (select coalesce(json_agg(c), '[]') from va_classes c where c.school_id = sc.id),
    'students', (select coalesce(json_agg(json_build_object(
        'id', s.id, 'first_name', s.first_name, 'last_name', s.last_name, 'student_code', s.student_code, 'email', s.email,
        'class_id', s.class_id, 'start_date', s.start_date, 'starting_absence_hours', s.starting_absence_hours, 'level', s.level,
        'status', s.status, 'active', s.active,
        'pauses', (select coalesce(json_agg(json_build_object('start_date', p.start_date, 'end_date', p.end_date, 'kind', p.kind)), '[]') from va_student_pauses p where p.student_id = s.id),
        'moves', (select coalesce(json_agg(json_build_object('effective_date', m.effective_date, 'from_class_id', m.from_class_id, 'to_class_id', m.to_class_id)), '[]') from va_class_moves m where m.student_id = s.id),
        'excuses', (select coalesce(json_agg(json_build_object('day', e.day, 'counts', e.counts, 'note', e.note)), '[]') from va_absence_excuses e where e.student_id = s.id),
        'removals', (select coalesce(json_agg(json_build_object('day', r.day, 'restored_at', r.restored_at)), '[]') from va_online_removals r where r.student_id = s.id),
        'punches', (select coalesce(json_agg(json_build_object('in_at', pu.in_at, 'out_at', pu.out_at) order by pu.in_at), '[]') from va_punches pu
                     where pu.student_id = s.id and pu.in_at >= (least(coalesce(sc.semester_start, s.start_date), s.start_date, current_date - 40)::timestamp - interval '1 day')),
        'keys', (select coalesce(json_agg(n.dedupe_key), '[]') from va_notices n where n.student_id = s.id and n.dedupe_key is not null)
      )), '[]') from va_students s where s.school_id = sc.id and s.status = 'enrolled' and s.active)
  )), '[]'::json)
  from va_schools sc where sc.active;
$$;

-- Saves notices the scheduler made (skips ones already made)
create or replace function public.va_notify_insert(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0; nid uuid;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into va_notices (school_id, student_id, kind, title, data, must_ack, send_email, dedupe_key, created_by_name)
    values ((r->>'school_id')::uuid, (r->>'student_id')::uuid, r->>'kind', r->>'title', coalesce(r->'data', '{}'::jsonb),
            coalesce(r->>'must_ack', 'none'), coalesce((r->>'send_email')::boolean, false), r->>'dedupe_key', 'Sent automatically')
    on conflict (student_id, dedupe_key) where dedupe_key is not null do nothing
    returning id into nid;
    if nid is not null then
      n := n + 1;
      if r->>'kind' = 'attendance' then
        insert into va_student_log (school_id, student_id, by_name, what)
        values ((r->>'school_id')::uuid, (r->>'student_id')::uuid, 'Sent automatically', 'Attendance Reporting Notice sent');
      end if;
    end if;
    nid := null;
  end loop;
  return n;
end $$;

-- Notices waiting to be emailed (or one notice, when staff just sent it)
create or replace function public.va_notify_pending(p_notice uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('notice', to_json(n), 'student', json_build_object(
           'first_name', s.first_name, 'last_name', s.last_name, 'student_code', s.student_code, 'email', s.email, 'level', s.level,
           'class_name', c.name, 'class_schedule', c.schedule),
         'school', json_build_object('id', sc.id, 'name', sc.name, 'timezone', sc.timezone, 'absence_limit_hours', sc.absence_limit_hours,
           'semester_name', sc.semester_name, 'levels', sc.levels, 'settings', sc.notice_settings)) order by n.created_at), '[]'::json)
    from va_notices n join va_students s on s.id = n.student_id join va_schools sc on sc.id = n.school_id left join va_classes c on c.id = s.class_id
   where n.send_email and n.emailed_at is null and n.email_tries < 5
     and (p_notice is null or n.id = p_notice);
$$;

create or replace function public.va_notify_mark(p_notice uuid, p_ok boolean, p_error text) returns void
language sql security definer set search_path = public as $$
  update va_notices set emailed_at = case when p_ok then now() else emailed_at end,
         email_error = case when p_ok then null else left(p_error, 500) end,
         email_tries = case when p_error = 'No email on file' then 99 else email_tries + 1 end
   where id = p_notice;
$$;

-- May this signed-in person ask for this notice to be emailed now?
create or replace function public.va_notify_can_send(p_caller uuid, p_notice uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_notices n join va_staff st on st.school_id = n.school_id
                  where n.id = p_notice and st.user_id = p_caller and st.active
                    and ('notices_send' = any(public.va_perms_of(p_caller)) or 'students_inactive' = any(public.va_perms_of(p_caller))));
$$;

-- ---------- Permissions on functions ----------
revoke execute on function public.va_perms_of(uuid) from public, anon;
grant execute on function public.va_perms_of(uuid) to authenticated;
revoke execute on function public.va__perms_raw(uuid) from public, anon, authenticated;
revoke execute on function public.va_excuse_absence(uuid, date, text, boolean) from public, anon;
grant execute on function public.va_excuse_absence(uuid, date, text, boolean) to authenticated;
revoke execute on function public.va_unexcuse_absence(uuid, date) from public, anon;
grant execute on function public.va_unexcuse_absence(uuid, date) to authenticated;
revoke execute on function public.va_create_notice(uuid, text, text, jsonb) from public, anon;
grant execute on function public.va_create_notice(uuid, text, text, jsonb) to authenticated;
revoke execute on function public.va_ack_notice(uuid, text) from public, anon;
grant execute on function public.va_ack_notice(uuid, text) to authenticated;
revoke execute on function public.va_keep_enrolled(uuid, date, text) from public, anon;
grant execute on function public.va_keep_enrolled(uuid, date, text) to authenticated;
revoke execute on function public.va_set_level(uuid, text) from public, anon;
grant execute on function public.va_set_level(uuid, text) to authenticated;
revoke execute on function public.va_start_semester(text, date, date, boolean) from public, anon;
grant execute on function public.va_start_semester(text, date, date, boolean) to authenticated;
revoke execute on function public.va_notify_snapshot() from public, anon, authenticated;
grant execute on function public.va_notify_snapshot() to service_role;
revoke execute on function public.va_notify_insert(jsonb) from public, anon, authenticated;
grant execute on function public.va_notify_insert(jsonb) to service_role;
revoke execute on function public.va_notify_pending(uuid) from public, anon, authenticated;
grant execute on function public.va_notify_pending(uuid) to service_role;
revoke execute on function public.va_notify_mark(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.va_notify_mark(uuid, boolean, text) to service_role;
revoke execute on function public.va_notify_can_send(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_notify_can_send(uuid, uuid) to service_role;

-- Live updates for notices and excused absences
do $$
declare t text;
begin
  foreach t in array array['va_notices','va_absence_excuses'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- One notice with everything needed to make its PDF, if this person may see it (staff of that school, or the student)
create or replace function public.va_notify_get(p_caller uuid, p_notice uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('notice', to_json(n), 'student', json_build_object(
           'first_name', s.first_name, 'last_name', s.last_name, 'student_code', s.student_code, 'email', s.email, 'level', s.level,
           'class_name', c.name, 'class_schedule', c.schedule),
         'school', json_build_object('id', sc.id, 'name', sc.name, 'timezone', sc.timezone, 'absence_limit_hours', sc.absence_limit_hours,
           'semester_name', sc.semester_name, 'levels', sc.levels, 'settings', sc.notice_settings))
    from va_notices n join va_students s on s.id = n.student_id join va_schools sc on sc.id = n.school_id left join va_classes c on c.id = s.class_id
   where n.id = p_notice
     and (s.user_id = p_caller
          or exists (select 1 from va_staff st where st.user_id = p_caller and st.school_id = n.school_id and st.active)
          or exists (select 1 from va_owners o where o.user_id = p_caller and o.viewing_school = n.school_id));
$$;
revoke execute on function public.va_notify_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_notify_get(uuid, uuid) to service_role;

-- Progress reports emailed
create or replace function public.va_create_notice(p_student uuid, p_kind text, p_title text, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare s record; nid uuid; ack text; mail boolean;
begin
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if p_kind in ('writeup','progress') and not public.va_can('notices_send') then raise exception 'Your login doesn''t allow sending notices'; end if;
  if p_kind = 'dismissal' and not public.va_can('students_inactive') then raise exception 'Your login doesn''t allow sending a dismissal letter'; end if;
  if p_kind not in ('writeup','progress','dismissal') then raise exception 'That kind of notice is sent automatically'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Enter a title'; end if;
  ack := case p_kind when 'writeup' then 'read' else 'none' end;
  mail := p_kind in ('writeup','dismissal','progress');
  insert into va_notices (school_id, student_id, kind, title, data, must_ack, send_email, created_by_name)
  values (s.school_id, s.id, p_kind, trim(p_title), coalesce(p_data, '{}'::jsonb), ack, mail, public.va__my_name())
  returning id into nid;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), case p_kind when 'writeup' then 'Write-up sent: ' when 'progress' then 'Progress report sent: ' else 'Dismissal letter sent: ' end || trim(p_title));
  return nid;
end $$;

-- ===== Mid-term progress reports (update-midterm.sql) =====
-- Vono Academy update: mid-term progress reports.
-- Run once in the SQL Editor, after update-notices.sql and update-progress-email.sql. Safe to run more than once.

-- One mid-term report per student per semester (or one for the whole program if the school has no semesters)
create table if not exists public.va_midterms (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  period_key text not null,
  period_label text,
  status text not null default 'draft' check (status in ('draft','sent')),
  data jsonb not null default '{}'::jsonb,
  notice_id uuid references public.va_notices(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by_name text,
  sent_at timestamptz,
  unique (student_id, period_key)
);
create index if not exists va_midterms_school on public.va_midterms (school_id, period_key);
alter table public.va_midterms enable row level security;
drop policy if exists midterms_read on public.va_midterms;
create policy midterms_read on public.va_midterms for select to authenticated
  using (school_id = public.va_my_school() and public.va_is_staff());
grant select on public.va_midterms to authenticated;

-- Save a draft, or save and send it to the student (pop-up they mark read + email with the PDF)
create or replace function public.va_save_midterm(p_student uuid, p_key text, p_label text, p_data jsonb, p_send boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; mt record; nid uuid;
begin
  if not public.va_can('notices_send') then raise exception 'Your login doesn''t allow sending notices'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if coalesce(trim(p_key), '') = '' then raise exception 'Missing report period'; end if;
  select * into mt from va_midterms where student_id = s.id and period_key = p_key;
  if found and mt.status = 'sent' then raise exception 'This mid-term report was already sent'; end if;

  insert into va_midterms (school_id, student_id, period_key, period_label, data, updated_at, updated_by_name)
  values (s.school_id, s.id, p_key, p_label, coalesce(p_data, '{}'::jsonb), now(), public.va__my_name())
  on conflict (student_id, period_key) do update
    set data = excluded.data, period_label = excluded.period_label, updated_at = now(), updated_by_name = excluded.updated_by_name
  returning * into mt;

  if p_send then
    insert into va_notices (school_id, student_id, kind, title, data, must_ack, send_email, created_by_name)
    values (s.school_id, s.id, 'midterm', 'Mid-term progress report' || coalesce(': ' || nullif(trim(p_label), ''), ''),
            coalesce(p_data, '{}'::jsonb) || jsonb_build_object('instructor', public.va__my_name()), 'read', true, public.va__my_name())
    returning id into nid;
    update va_midterms set status = 'sent', sent_at = now(), notice_id = nid where id = mt.id;
    insert into va_student_log (school_id, student_id, by_name, what)
    values (s.school_id, s.id, public.va__my_name(), 'Mid-term progress report sent' || coalesce(': ' || nullif(trim(p_label), ''), ''));
  end if;
  return mt.id;
end $$;
revoke execute on function public.va_save_midterm(uuid, text, text, jsonb, boolean) from public, anon;
grant execute on function public.va_save_midterm(uuid, text, text, jsonb, boolean) to authenticated;

-- Live updates
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'va_midterms') then
    alter publication supabase_realtime add table public.va_midterms;
  end if;
end $$;

-- For "Preview" before sending: the student and school details, if this person may send notices there
create or replace function public.va_notify_preview_item(p_caller uuid, p_student uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('student', json_build_object(
           'first_name', s.first_name, 'last_name', s.last_name, 'student_code', s.student_code, 'email', s.email, 'level', s.level,
           'class_name', c.name, 'class_schedule', c.schedule),
         'school', json_build_object('id', sc.id, 'name', sc.name, 'timezone', sc.timezone, 'absence_limit_hours', sc.absence_limit_hours,
           'semester_name', sc.semester_name, 'levels', sc.levels, 'settings', sc.notice_settings))
    from va_students s join va_schools sc on sc.id = s.school_id left join va_classes c on c.id = s.class_id
   where s.id = p_student
     and exists (select 1 from va_staff st where st.user_id = p_caller and st.school_id = s.school_id and st.active
                   and 'notices_send' = any(public.va_perms_of(p_caller)));
$$;
revoke execute on function public.va_notify_preview_item(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_notify_preview_item(uuid, uuid) to service_role;

-- ===== End of course report cards (update-reportcards.sql) =====
-- Vono Academy update: end-of-course report cards.
-- Run once in the SQL Editor, after update-midterm.sql. Safe to run more than once.

-- Allow the new kind of notice
alter table public.va_notices drop constraint if exists va_notices_kind_check;
alter table public.va_notices add constraint va_notices_kind_check
  check (kind in ('writeup','progress','checkin','attendance','dismissal','midterm','reportcard'));

-- One end-of-course report card per student per semester (or one for the whole program if the school has no semesters)
create table if not exists public.va_reportcards (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  period_key text not null,
  period_label text,
  status text not null default 'draft' check (status in ('draft','sent')),
  data jsonb not null default '{}'::jsonb,
  notice_id uuid references public.va_notices(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by_name text,
  sent_at timestamptz,
  unique (student_id, period_key)
);
create index if not exists va_reportcards_school on public.va_reportcards (school_id, period_key);
alter table public.va_reportcards enable row level security;
drop policy if exists reportcards_read on public.va_reportcards;
create policy reportcards_read on public.va_reportcards for select to authenticated
  using (school_id = public.va_my_school() and public.va_is_staff());
grant select on public.va_reportcards to authenticated;

-- Save a draft, or save and send it to the student (pop-up they mark read + email with the PDF)
create or replace function public.va_save_reportcard(p_student uuid, p_key text, p_label text, p_data jsonb, p_send boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; mt record; nid uuid;
begin
  if not public.va_can('notices_send') then raise exception 'Your login doesn''t allow sending notices'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if s.status not in ('enrolled', 'graduated') then raise exception 'Report cards are only for enrolled or graduated students'; end if;
  if coalesce(trim(p_key), '') = '' then raise exception 'Missing report period'; end if;
  select * into mt from va_reportcards where student_id = s.id and period_key = p_key;
  if found and mt.status = 'sent' then raise exception 'This report card was already sent'; end if;

  insert into va_reportcards (school_id, student_id, period_key, period_label, data, updated_at, updated_by_name)
  values (s.school_id, s.id, p_key, p_label, coalesce(p_data, '{}'::jsonb), now(), public.va__my_name())
  on conflict (student_id, period_key) do update
    set data = excluded.data, period_label = excluded.period_label, updated_at = now(), updated_by_name = excluded.updated_by_name
  returning * into mt;

  if p_send then
    insert into va_notices (school_id, student_id, kind, title, data, must_ack, send_email, created_by_name)
    values (s.school_id, s.id, 'reportcard', 'Report card' || coalesce(': ' || nullif(trim(p_label), ''), ''),
            coalesce(p_data, '{}'::jsonb) || jsonb_build_object('instructor', public.va__my_name()), 'read', true, public.va__my_name())
    returning id into nid;
    update va_reportcards set status = 'sent', sent_at = now(), notice_id = nid where id = mt.id;
    insert into va_student_log (school_id, student_id, by_name, what)
    values (s.school_id, s.id, public.va__my_name(), 'Report card sent' || coalesce(': ' || nullif(trim(p_label), ''), ''));
  end if;
  return mt.id;
end $$;
revoke execute on function public.va_save_reportcard(uuid, text, text, jsonb, boolean) from public, anon;
grant execute on function public.va_save_reportcard(uuid, text, text, jsonb, boolean) to authenticated;

-- Starting a new semester with "move everyone up a level" skips students whose report card
-- for the semester that's ending says not to move them up
create or replace function public.va_start_semester(p_name text, p_start date, p_end date, p_move_up boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare sc record; old_end date;
begin
  if not public.va_can('settings') then raise exception 'Your login doesn''t allow changing school settings'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name for the new semester'; end if;
  if p_start is null or p_end is null then raise exception 'Enter the first and last day'; end if;
  if p_end <= p_start then raise exception 'The last day must be after the first day'; end if;
  select * into sc from va_schools where id = public.va_my_school();
  if sc.semester_start is not null then
    if p_start <= sc.semester_start then raise exception 'The new semester must start after the current one started (%)', to_char(sc.semester_start, 'Mon FMDD, YYYY'); end if;
    old_end := least(coalesce(sc.semester_end, p_start - 1), p_start - 1);
    insert into va_semesters (school_id, name, start_date, end_date, ended_by_name)
    values (sc.id, coalesce(nullif(trim(sc.semester_name), ''), 'Semester starting ' || to_char(sc.semester_start, 'Mon FMDD, YYYY')),
            sc.semester_start, old_end, public.va__my_name());
  end if;
  update va_schools set semester_name = trim(p_name), semester_start = p_start, semester_end = p_end where id = sc.id;
  if coalesce(p_move_up, false) then
    update va_students st set level = sc.levels[array_position(sc.levels, st.level) + 1]
     where st.school_id = sc.id and st.status = 'enrolled' and st.level is not null
       and array_position(sc.levels, st.level) is not null and array_position(sc.levels, st.level) < array_length(sc.levels, 1)
       and not exists (select 1 from va_reportcards r where r.student_id = st.id and r.status = 'sent'
                         and r.period_key = sc.semester_start::text and coalesce(r.data->>'move_up', 'true') = 'false');
  end if;
end $$;
revoke execute on function public.va_start_semester(text, date, date, boolean) from public, anon;
grant execute on function public.va_start_semester(text, date, date, boolean) to authenticated;

-- Live updates
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'va_reportcards') then
    alter publication supabase_realtime add table public.va_reportcards;
  end if;
end $$;

-- ===== Transcripts (update-transcripts.sql) =====
-- Vono Academy update: transcripts.
-- Run once in the SQL Editor, after update-reportcards.sql. Safe to run more than once.

-- Semesters from before Vono Academy (typed in from old records), shown on the transcript
create table if not exists public.va_past_semesters (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  name text not null,
  level text,
  start_date date not null,
  end_date date not null,
  scheduled_hours numeric,
  attended_hours numeric not null default 0,
  absence_hours numeric,
  final_grade numeric,
  result text check (result in ('Passed','Did not pass','Incomplete','Withdrew')),
  created_by_name text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists va_past_semesters_student on public.va_past_semesters (student_id, start_date);
alter table public.va_past_semesters enable row level security;
drop policy if exists past_semesters_read on public.va_past_semesters;
create policy past_semesters_read on public.va_past_semesters for select to authenticated
  using ((school_id = public.va_my_school() and public.va_is_staff())
      or student_id in (select id from public.va_students where user_id = auth.uid()));
grant select on public.va_past_semesters to authenticated;

-- Students can see their own sent report cards (for their unofficial transcript)
drop policy if exists reportcards_student on public.va_reportcards;
create policy reportcards_student on public.va_reportcards for select to authenticated
  using (status = 'sent' and student_id in (select id from public.va_students where user_id = auth.uid()));

-- Add or change a past semester (p_id null = add)
create or replace function public.va_save_past_semester(p_id uuid, p_student uuid, p_name text, p_level text, p_start date, p_end date,
  p_scheduled numeric, p_attended numeric, p_absence numeric, p_grade numeric, p_result text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s record; nid uuid;
begin
  if not public.va_can('students_edit') then raise exception 'Your login doesn''t allow changing student records'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the semester name'; end if;
  if p_start is null or p_end is null then raise exception 'Enter the first and last day'; end if;
  if p_end < p_start then raise exception 'The last day must be after the first day'; end if;
  if p_attended is null or p_attended < 0 then raise exception 'Enter the hours attended'; end if;
  if p_grade is not null and (p_grade < 0 or p_grade > 100) then raise exception 'The grade must be between 0 and 100'; end if;
  if p_id is null then
    insert into va_past_semesters (school_id, student_id, name, level, start_date, end_date, scheduled_hours, attended_hours, absence_hours, final_grade, result, created_by_name)
    values (s.school_id, s.id, trim(p_name), nullif(trim(p_level), ''), p_start, p_end, p_scheduled, p_attended, p_absence, p_grade, nullif(p_result, ''), public.va__my_name())
    returning id into nid;
    insert into va_student_log (school_id, student_id, by_name, what) values (s.school_id, s.id, public.va__my_name(), 'Past semester added to transcript: ' || trim(p_name));
  else
    update va_past_semesters set name = trim(p_name), level = nullif(trim(p_level), ''), start_date = p_start, end_date = p_end, scheduled_hours = p_scheduled,
      attended_hours = p_attended, absence_hours = p_absence, final_grade = p_grade, result = nullif(p_result, '')
     where id = p_id and student_id = s.id returning id into nid;
    if nid is null then raise exception 'Semester not found'; end if;
    insert into va_student_log (school_id, student_id, by_name, what) values (s.school_id, s.id, public.va__my_name(), 'Past semester changed on transcript: ' || trim(p_name));
  end if;
  return nid;
end $$;
revoke execute on function public.va_save_past_semester(uuid, uuid, text, text, date, date, numeric, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.va_save_past_semester(uuid, uuid, text, text, date, date, numeric, numeric, numeric, numeric, text) to authenticated;

create or replace function public.va_delete_past_semester(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not public.va_can('students_edit') then raise exception 'Your login doesn''t allow changing student records'; end if;
  select * into r from va_past_semesters where id = p_id and school_id = public.va_my_school();
  if not found then raise exception 'Semester not found'; end if;
  delete from va_past_semesters where id = r.id;
  insert into va_student_log (school_id, student_id, by_name, what) values (r.school_id, r.student_id, public.va__my_name(), 'Past semester removed from transcript: ' || r.name);
end $$;
revoke execute on function public.va_delete_past_semester(uuid) from public, anon;
grant execute on function public.va_delete_past_semester(uuid) to authenticated;

-- ===== Students who change schools (update-school-change.sql) =====
-- Vono Academy update: students who change schools.
-- Run once in the SQL Editor. Safe to run more than once.
-- One login, a separate record at each school. When a student is added at a new school with the
-- same email, their login moves to the new school's record the next time they sign in.

alter table public.va_students add column if not exists account_moved_at timestamptz;
alter table public.va_students add column if not exists welcome_pending boolean not null default false;

create or replace function public.va_link_account() returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r record; em text; v uuid; nid uuid;
begin
  if uid is null then return json_build_object('role', null); end if;
  if exists (select 1 from va_owners where user_id = uid) then
    v := public.va__owner_viewing();
    return json_build_object('role', 'owner', 'name', (select name from va_owners where user_id = uid), 'username', (select username from va_owners where user_id = uid), 'viewing', v,
      'viewing_name', (select name from va_schools where id = v),
      'perms', case when v is null then '{}'::text[] else array['dashboard','students_view','flags_view'] end);
  end if;
  select s.*, c.active as school_on into r from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if not r.active then return json_build_object('role', null, 'inactive', true); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true, 'is_director', r.role = 'director'); end if;
    update va_staff set last_sign_in = now() where user_id = uid;
    return json_build_object('role', r.role, 'school_id', r.school_id, 'name', r.name, 'username', r.username,
      'must_change', r.must_change, 'perms', public.va_perms_of(uid));
  end if;
  -- A student's login can move to a new school: if their linked record is closed (or a newer school
  -- has added them with the same email), the login moves to the newest open record.
  select lower(email) into em from auth.users where id = uid and email_confirmed_at is not null;
  select s.id, s.school_id, s.username, s.created_at, s.status, s.status_date, c.active as school_on into r
    from va_students s join va_schools c on c.id = s.school_id where s.user_id = uid order by s.created_at desc limit 1;
  if em is not null then
    select s.id into nid from va_students s join va_schools c on c.id = s.school_id
     where s.user_id is null and lower(s.email) = em and c.active and not public.va__student_closed(s.status, s.status_date)
       and (r.id is null
            or ((public.va__student_closed(r.status, r.status_date) or not r.school_on or s.created_at > r.created_at) and s.school_id <> r.school_id))
     order by s.created_at desc limit 1;
    if nid is not null then
      if r.id is not null then
        update va_students set user_id = null, username = null, account_moved_at = now() where user_id = uid;
        update va_students set user_id = uid, username = r.username, welcome_pending = true, account_moved_at = null where id = nid;
      else
        update va_students set user_id = uid, account_moved_at = null where id = nid;
      end if;
    end if;
  end if;
  select s.id, s.school_id, s.username, s.locked_at, s.must_change, s.status, s.status_date, c.active as school_on into r
    from va_students s join va_schools c on c.id = s.school_id where s.user_id = uid order by s.created_at desc limit 1;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if public.va__student_closed(r.status, r.status_date) then return json_build_object('role', null, 'closed', true, 'graduated', r.status = 'graduated'); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true); end if;
    return json_build_object('role', 'student', 'school_id', r.school_id, 'username', r.username, 'must_change', r.must_change);
  end if;
  return json_build_object('role', null);
end $$;

revoke execute on function public.va_link_account() from public, anon;
grant execute on function public.va_link_account() to authenticated;

-- The student taps "Got it" on the welcome card at their new school
create or replace function public.va_dismiss_welcome() returns void
language sql security definer set search_path = public as $$
  update va_students set welcome_pending = false where user_id = auth.uid();
$$;
revoke execute on function public.va_dismiss_welcome() from public, anon;
grant execute on function public.va_dismiss_welcome() to authenticated;

-- ===== State forms (update-state-forms.sql) =====
-- Vono Academy update: state forms (upload a blank state board form, Vono support sets it up, the school fills it in).
-- Run once in the SQL Editor. Safe to run more than once.

create table if not exists public.va_state_forms (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  name text not null,
  per text not null check (per in ('student','month')),
  file_name text not null,
  file_type text not null,
  file_b64 text not null,
  status text not null default 'setup' check (status in ('setup','ready','returned')),
  note text,
  mapping jsonb,
  uploaded_by_name text,
  created_at timestamptz not null default now(),
  ready_at timestamptz
);
create index if not exists va_state_forms_school on public.va_state_forms (school_id);
alter table public.va_state_forms enable row level security;
-- No direct reads: the file is large, so the app uses the functions below.

create table if not exists public.va_state_form_fills (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  form_id uuid not null references public.va_state_forms(id) on delete cascade,
  student_id uuid references public.va_students(id) on delete set null,
  label text,
  vals jsonb not null default '{}'::jsonb,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists va_state_form_fills_school on public.va_state_form_fills (school_id, created_at desc);
alter table public.va_state_form_fills enable row level security;
drop policy if exists form_fills_read on public.va_state_form_fills;
create policy form_fills_read on public.va_state_form_fills for select to authenticated
  using (school_id = public.va_my_school() and public.va_is_staff());
grant select on public.va_state_form_fills to authenticated;

-- ----- School side -----
-- The school's forms (without the file)
create or replace function public.va_state_forms_list() returns table (id uuid, name text, per text, file_name text, status text, note text, uploaded_by_name text, created_at timestamptz, ready_at timestamptz, labels jsonb)
language sql stable security definer set search_path = public as $$
  select f.id, f.name, f.per, f.file_name, f.status, f.note, f.uploaded_by_name, f.created_at, f.ready_at,
         case when f.status = 'ready' then f.mapping->'labels' else null end
    from va_state_forms f
   where f.school_id = public.va_my_school() and public.va_is_staff()
   order by f.created_at;
$$;
revoke execute on function public.va_state_forms_list() from public, anon;
grant execute on function public.va_state_forms_list() to authenticated;

create or replace function public.va_upload_state_form(p_name text, p_per text, p_file_name text, p_file_type text, p_b64 text) returns uuid
language plpgsql security definer set search_path = public as $$
declare nid uuid; sid uuid := public.va_my_school();
begin
  if not public.va_can('reports') then raise exception 'Your login doesn''t allow state forms'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the form name'; end if;
  if p_per not in ('student','month') then raise exception 'Choose who''s on the form'; end if;
  if coalesce(p_b64, '') = '' then raise exception 'Choose a file'; end if;
  if length(p_b64) > 14000000 then raise exception 'That file is too big (10 MB at most)'; end if;
  if (select count(*) from va_state_forms where school_id = sid) >= 25 then raise exception 'You already have 25 forms. Remove one first.'; end if;
  insert into va_state_forms (school_id, name, per, file_name, file_type, file_b64, uploaded_by_name)
  values (sid, trim(p_name), p_per, p_file_name, coalesce(p_file_type, ''), p_b64, public.va__my_name()) returning id into nid;
  return nid;
end $$;
revoke execute on function public.va_upload_state_form(text, text, text, text, text) from public, anon;
grant execute on function public.va_upload_state_form(text, text, text, text, text) to authenticated;

create or replace function public.va_remove_state_form(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_can('reports') then raise exception 'Your login doesn''t allow state forms'; end if;
  delete from va_state_forms where id = p_id and school_id = public.va_my_school();
  if not found then raise exception 'Form not found'; end if;
end $$;
revoke execute on function public.va_remove_state_form(uuid) from public, anon;
grant execute on function public.va_remove_state_form(uuid) to authenticated;

-- Save the values for one filled copy (the PDF is made from these)
create or replace function public.va_save_form_fill(p_form uuid, p_student uuid, p_label text, p_vals jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare f record; nid uuid;
begin
  if not public.va_can('reports') then raise exception 'Your login doesn''t allow state forms'; end if;
  select * into f from va_state_forms where id = p_form and school_id = public.va_my_school();
  if not found then raise exception 'Form not found'; end if;
  if f.status <> 'ready' then raise exception 'This form isn''t set up yet'; end if;
  if p_student is not null and not exists (select 1 from va_students where id = p_student and school_id = f.school_id) then raise exception 'Student not found'; end if;
  insert into va_state_form_fills (school_id, form_id, student_id, label, vals, created_by_name)
  values (f.school_id, f.id, p_student, p_label, coalesce(p_vals, '{}'::jsonb), public.va__my_name()) returning id into nid;
  return nid;
end $$;
revoke execute on function public.va_save_form_fill(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.va_save_form_fill(uuid, uuid, text, jsonb) to authenticated;

-- ----- Owner side (Form requests) -----
create or replace function public.va_owner_form_requests() returns table (id uuid, school_id uuid, school_name text, school_state text, name text, per text, file_name text, file_type text, status text, note text, mapping jsonb, uploaded_by_name text, created_at timestamptz, ready_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.va_is_owner() then raise exception 'Owners only'; end if;
  return query select f.id, f.school_id, s.name, s.state, f.name, f.per, f.file_name, f.file_type, f.status, f.note, f.mapping, f.uploaded_by_name, f.created_at, f.ready_at
    from va_state_forms f join va_schools s on s.id = f.school_id order by (f.status = 'ready'), f.created_at;
end $$;
revoke execute on function public.va_owner_form_requests() from public, anon;
grant execute on function public.va_owner_form_requests() to authenticated;

create or replace function public.va_owner_form_file(p_id uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare f record;
begin
  if not public.va_is_owner() then raise exception 'Owners only'; end if;
  select file_name, file_type, file_b64 into f from va_state_forms where id = p_id;
  if not found then raise exception 'Form not found'; end if;
  return json_build_object('file_name', f.file_name, 'file_type', f.file_type, 'b64', f.file_b64);
end $$;
revoke execute on function public.va_owner_form_file(uuid) from public, anon;
grant execute on function public.va_owner_form_file(uuid) to authenticated;

-- p_status: 'setup' (save code only), 'ready', or 'returned' (sent back to the school with a note)
create or replace function public.va_owner_set_form(p_id uuid, p_mapping jsonb, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_is_owner() then raise exception 'Owners only'; end if;
  if p_status not in ('setup','ready','returned') then raise exception 'Unknown status'; end if;
  if p_status = 'ready' and (p_mapping is null or jsonb_typeof(p_mapping) <> 'object') then raise exception 'Paste the setup code first'; end if;
  update va_state_forms set mapping = coalesce(p_mapping, mapping), status = p_status, note = nullif(trim(coalesce(p_note, '')), ''),
         ready_at = case when p_status = 'ready' then now() else ready_at end
   where id = p_id;
  if not found then raise exception 'Form not found'; end if;
end $$;
revoke execute on function public.va_owner_set_form(uuid, jsonb, text, text) from public, anon;
grant execute on function public.va_owner_set_form(uuid, jsonb, text, text) to authenticated;

-- Replace the school's upload with a PDF version (for Word uploads)
create or replace function public.va_owner_replace_form_file(p_id uuid, p_file_name text, p_b64 text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_is_owner() then raise exception 'Owners only'; end if;
  if length(coalesce(p_b64, '')) > 14000000 then raise exception 'That file is too big (10 MB at most)'; end if;
  update va_state_forms set file_name = p_file_name, file_type = 'application/pdf', file_b64 = p_b64 where id = p_id;
  if not found then raise exception 'Form not found'; end if;
end $$;
revoke execute on function public.va_owner_replace_form_file(uuid, text, text) from public, anon;
grant execute on function public.va_owner_replace_form_file(uuid, text, text) to authenticated;

-- Copy a finished form's setup to another school (same state board form)
create or replace function public.va_owner_copy_form(p_from uuid, p_school uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare f record; nid uuid;
begin
  if not public.va_is_owner() then raise exception 'Owners only'; end if;
  select * into f from va_state_forms where id = p_from and status = 'ready';
  if not found then raise exception 'Only a ready form can be copied'; end if;
  insert into va_state_forms (school_id, name, per, file_name, file_type, file_b64, status, mapping, uploaded_by_name, ready_at)
  values (p_school, f.name, f.per, f.file_name, f.file_type, f.file_b64, 'ready', f.mapping, 'Vono Academy support', now()) returning id into nid;
  return nid;
end $$;
revoke execute on function public.va_owner_copy_form(uuid, uuid) from public, anon;
grant execute on function public.va_owner_copy_form(uuid, uuid) to authenticated;

-- ----- For the va-notify function (service role only) -----
-- A filled copy: the form, its setup, the saved values. Checks the caller belongs to that school.
create or replace function public.va_notify_form_fill(p_caller uuid, p_fill uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('b64', f.file_b64, 'mapping', f.mapping, 'vals', x.vals, 'name', f.name, 'label', x.label)
    from va_state_form_fills x join va_state_forms f on f.id = x.form_id
   where x.id = p_fill
     and exists (select 1 from va_staff st where st.user_id = p_caller and st.school_id = x.school_id and st.active
                   and 'reports' = any(public.va_perms_of(p_caller)));
$$;
revoke execute on function public.va_notify_form_fill(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_notify_form_fill(uuid, uuid) to service_role;

-- For Test fill: owners only
create or replace function public.va_notify_form_test(p_caller uuid, p_form uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('b64', f.file_b64, 'mapping', f.mapping, 'name', f.name)
    from va_state_forms f
   where f.id = p_form and exists (select 1 from va_owners o where o.user_id = p_caller);
$$;
revoke execute on function public.va_notify_form_test(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_notify_form_test(uuid, uuid) to service_role;

-- ===== Delete a school (update-delete-school.sql) =====
-- Vono Academy update: owners can delete a school (after turning it off).
-- Run once in the SQL Editor. Safe to run more than once.

-- What a delete would remove (for the confirm screen)
create or replace function public.va_owner_school_counts(p_school uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  return json_build_object(
    'students', (select count(*) from va_students where school_id = p_school),
    'classes', (select count(*) from va_classes where school_id = p_school),
    'semesters', (select count(*) from va_semesters where school_id = p_school),
    'staff', (select coalesce(json_agg(coalesce(nullif(username, ''), name) order by created_at), '[]'::json) from va_staff where school_id = p_school));
end $$;
revoke execute on function public.va_owner_school_counts(uuid) from public, anon;
grant execute on function public.va_owner_school_counts(uuid) to authenticated;

-- Delete a school for good: it must be turned off, and the name typed exactly.
create or replace function public.va_owner_delete_school(p_school uuid, p_confirm_name text) returns void
language plpgsql security definer set search_path = public as $$
declare sc record;
begin
  perform public.va__require_owner();
  select * into sc from va_schools where id = p_school;
  if not found then raise exception 'School not found'; end if;
  if sc.active then raise exception 'Turn the school off first, then delete it.'; end if;
  if trim(coalesce(p_confirm_name, '')) <> trim(sc.name) then raise exception 'The name doesn''t match. Type it exactly as shown.'; end if;
  -- Staff logins belong only to this school; owners are never removed
  delete from auth.users where id in (
    select user_id from va_staff where school_id = sc.id and user_id not in (select user_id from va_owners));
  update va_owners set viewing_school = null where viewing_school = sc.id;
  delete from va_schools where id = sc.id;
end $$;
revoke execute on function public.va_owner_delete_school(uuid, text) from public, anon;
grant execute on function public.va_owner_delete_school(uuid, text) to authenticated;

-- ===== Notices keep an exact copy (update-notice-copies.sql) =====
-- Vono Academy update: every notice keeps an exact copy of how it was sent.
-- The school's letterhead, logo and letter wording, and the student's class and level, are saved with
-- each notice when it's created. Its PDF always uses that saved copy, even if settings change later.
-- Run once in the SQL Editor. Safe to run more than once.

create table if not exists public.va_notice_copies (
  notice_id uuid primary key references public.va_notices(id) on delete cascade,
  school jsonb not null,
  student jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.va_notice_copies enable row level security;   -- no direct reads; only the va-notify function uses it

create or replace function public.va__school_json(p_school uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', sc.id, 'name', sc.name, 'timezone', sc.timezone, 'absence_limit_hours', sc.absence_limit_hours,
           'semester_name', sc.semester_name, 'levels', to_jsonb(sc.levels), 'settings', sc.notice_settings)
    from va_schools sc where sc.id = p_school;
$$;
create or replace function public.va__student_json(p_student uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('first_name', s.first_name, 'last_name', s.last_name, 'student_code', s.student_code, 'email', s.email, 'level', s.level,
           'class_name', c.name, 'class_schedule', c.schedule)
    from va_students s left join va_classes c on c.id = s.class_id where s.id = p_student;
$$;
revoke execute on function public.va__school_json(uuid) from public, anon, authenticated;
revoke execute on function public.va__student_json(uuid) from public, anon, authenticated;

-- Save the copy the moment a notice is created, however it was created
create or replace function public.va__notice_copy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into va_notice_copies (notice_id, school, student)
  values (new.id, public.va__school_json(new.school_id), public.va__student_json(new.student_id))
  on conflict (notice_id) do nothing;
  return new;
end $$;
drop trigger if exists va_notice_copy on public.va_notices;
create trigger va_notice_copy after insert on public.va_notices for each row execute function public.va__notice_copy();

-- Letters use the saved copy (the email still goes to the student's current address)
create or replace function public.va_notify_get(p_caller uuid, p_notice uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('notice', to_json(n),
         'student', coalesce(k.student, public.va__student_json(s.id)) || jsonb_build_object('email', s.email),
         'school', coalesce(k.school, public.va__school_json(n.school_id)))
    from va_notices n join va_students s on s.id = n.student_id left join va_notice_copies k on k.notice_id = n.id
   where n.id = p_notice
     and (s.user_id = p_caller
          or exists (select 1 from va_staff st where st.user_id = p_caller and st.school_id = n.school_id and st.active)
          or exists (select 1 from va_owners o where o.user_id = p_caller and o.viewing_school = n.school_id));
$$;
revoke execute on function public.va_notify_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.va_notify_get(uuid, uuid) to service_role;

create or replace function public.va_notify_pending(p_notice uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('notice', to_json(n),
           'student', coalesce(k.student, public.va__student_json(s.id)) || jsonb_build_object('email', s.email),
           'school', coalesce(k.school, public.va__school_json(n.school_id))) order by n.created_at), '[]'::json)
    from va_notices n join va_students s on s.id = n.student_id left join va_notice_copies k on k.notice_id = n.id
   where n.send_email and n.emailed_at is null and n.email_tries < 5
     and (p_notice is null or n.id = p_notice);
$$;
revoke execute on function public.va_notify_pending(uuid) from public, anon, authenticated;
grant execute on function public.va_notify_pending(uuid) to service_role;

-- Vono Academy: fit any clock-hour program (barbering, cosmetology, esthetics, nails, massage...)
-- New schools start with no levels (levels are optional). Existing schools keep the levels they have.
alter table public.va_schools alter column levels set default '{}';

-- Schools already using Vono Academy are barber schools: set their program to Barbering
-- so their transcripts keep saying "Barbering". Change it any time in School settings > Notices.
update public.va_schools
   set notice_settings = coalesce(notice_settings, '{}'::jsonb) || '{"program":"Barbering"}'::jsonb
 where coalesce(notice_settings->>'program', '') = '';
-- Vono Academy: "Request a demo" form on vonoacademy.com
-- Requests are saved here and emailed to every owner login. Only owners can see them.
create table if not exists public.va_demo_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  school text not null,
  email text not null,
  phone text,
  programs text,
  students text,
  notes text,
  status text not null default 'new',
  emailed boolean not null default false,
  email_error text
);
do $$ begin
  alter table public.va_demo_requests add constraint va_demo_requests_status_ck check (status in ('new','contacted','closed'));
exception when duplicate_object then null; end $$;
alter table public.va_demo_requests enable row level security;
-- No policies: the website saves through the va-notify function, owners read through the functions below.

-- Called only by the va-notify function (secret key). Saves the request and returns the owner emails.
create or replace function public.va_demo_request_add(p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  nm text := left(trim(coalesce(p->>'name', '')), 120);
  sc text := left(trim(coalesce(p->>'school', '')), 160);
  em text := left(lower(trim(coalesce(p->>'email', ''))), 200);
  rid uuid;
begin
  if nm = '' or sc = '' or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please fill in your name, school and a valid email.'; end if;
  if (select count(*) from va_demo_requests where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'We’re getting a lot of requests right now. Please email us instead.';
  end if;
  if exists (select 1 from va_demo_requests where email = em and created_at > now() - interval '10 minutes') then
    raise exception 'We already have your request. We’ll be in touch soon.';
  end if;
  insert into va_demo_requests (name, school, email, phone, programs, students, notes)
  values (nm, sc, em, nullif(left(trim(coalesce(p->>'phone', '')), 40), ''), nullif(left(trim(coalesce(p->>'programs', '')), 200), ''),
          nullif(left(trim(coalesce(p->>'students', '')), 40), ''), nullif(left(trim(coalesce(p->>'notes', '')), 2000), ''))
  returning id into rid;
  return json_build_object('id', rid, 'to', coalesce((select json_agg(u.email) from va_owners o join auth.users u on u.id = o.user_id where u.email is not null), '[]'::json));
end $$;
revoke execute on function public.va_demo_request_add(jsonb) from public, anon, authenticated;
grant execute on function public.va_demo_request_add(jsonb) to service_role;

create or replace function public.va_demo_request_mark(p_id uuid, p_ok boolean, p_error text) returns void
language sql security definer set search_path = public as $$
  update va_demo_requests set emailed = p_ok, email_error = case when p_ok then null else p_error end where id = p_id;
$$;
revoke execute on function public.va_demo_request_mark(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.va_demo_request_mark(uuid, boolean, text) to service_role;

-- Owner panel: list and update
create or replace function public.va_owner_demo_requests() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not va_is_owner() then raise exception 'Owners only'; end if;
  return coalesce((select json_agg(r order by r.created_at desc) from va_demo_requests r), '[]'::json);
end $$;
revoke execute on function public.va_owner_demo_requests() from public, anon;
grant execute on function public.va_owner_demo_requests() to authenticated;

create or replace function public.va_owner_demo_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not va_is_owner() then raise exception 'Owners only'; end if;
  if p_status not in ('new','contacted','closed') then raise exception 'Unknown status'; end if;
  update va_demo_requests set status = p_status where id = p_id;
end $$;
revoke execute on function public.va_owner_demo_status(uuid, text) from public, anon;
grant execute on function public.va_owner_demo_status(uuid, text) to authenticated;

-- =====================================================================
-- Vono Academy: employee hours, and student hours on the time clock
-- Employees clock in and out on the time clock with an Employee ID.
-- Their time is kept apart from student hours. Managing employees and
-- their hours needs the "Staff and logins" permission (directors have it).
-- =====================================================================

create table if not exists public.va_employees (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  name text not null,
  email text,
  employee_code text not null,
  active boolean not null default true,
  user_id uuid references auth.users(id) on delete set null,   -- their staff login, for "My hours"
  self_view boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists va_employees_code_uq on public.va_employees (school_id, employee_code);
create index if not exists va_employees_user on public.va_employees (user_id);

create table if not exists public.va_emp_punches (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  employee_id uuid not null references public.va_employees(id) on delete cascade,
  in_at timestamptz not null,
  out_at timestamptz,
  source text not null default 'kiosk',      -- kiosk, offline, manual
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists va_emp_punches_emp on public.va_emp_punches (employee_id, in_at);
create index if not exists va_emp_punches_open on public.va_emp_punches (school_id) where out_at is null;

-- Every change to an employee's time is kept
create table if not exists public.va_emp_punch_edits (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  punch_id uuid not null references public.va_emp_punches(id) on delete cascade,
  old_in timestamptz, old_out timestamptz, new_in timestamptz, new_out timestamptz,
  note text not null,
  by_user uuid, by_name text,
  created_at timestamptz not null default now()
);

alter table public.va_employees enable row level security;
alter table public.va_emp_punches enable row level security;
alter table public.va_emp_punch_edits enable row level security;
-- No direct access: everything goes through the functions below.

create or replace function public.va__emp_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing employees'; end if;
  return public.va_my_school();
end $$;

-- Student IDs and Employee IDs share the time clock keypad, so they can't match
create or replace function public.va__code_clash() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'va_students' then
    if exists (select 1 from va_employees where school_id = new.school_id and employee_code = trim(new.student_code)) then
      raise exception 'That student ID is already an Employee ID. Choose another.';
    end if;
  else
    if exists (select 1 from va_students where school_id = new.school_id and student_code = trim(new.employee_code)) then
      raise exception 'That Employee ID is already a student ID. Choose another.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists va_students_code_clash on public.va_students;
create trigger va_students_code_clash before insert or update of student_code on public.va_students for each row execute function public.va__code_clash();
drop trigger if exists va_employees_code_clash on public.va_employees;
create trigger va_employees_code_clash before insert or update of employee_code on public.va_employees for each row execute function public.va__code_clash();

-- Settings: {on, lunch_min, lunch_after} saved in notice_settings.emp
create or replace function public.va_emp_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin();
begin
  update va_schools set notice_settings = coalesce(notice_settings, '{}'::jsonb) || jsonb_build_object('emp', jsonb_build_object(
    'on', coalesce((p->>'on')::boolean, false),
    'lunch_min', greatest(0, least(120, coalesce((p->>'lunch_min')::int, 0))),
    'lunch_after', greatest(0, least(16, coalesce((p->>'lunch_after')::numeric, 6)))))
  where id = sid;
end $$;

create or replace function public.va_emp_list() returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin();
begin
  return coalesce((select json_agg(json_build_object('id', e.id, 'name', e.name, 'email', e.email, 'employee_code', e.employee_code, 'active', e.active,
      'user_id', e.user_id, 'self_view', e.self_view,
      'login_name', (select coalesce(s.name, s.username) from va_staff s where s.user_id = e.user_id),
      'clocked_in', (select p.in_at from va_emp_punches p where p.employee_id = e.id and p.out_at is null and p.in_at > now() - interval '20 hours' order by p.in_at desc limit 1))
    order by e.active desc, e.name) from va_employees e where e.school_id = sid), '[]'::json);
end $$;

create or replace function public.va_emp_save(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin(); eid uuid := nullif(p->>'id', '')::uuid;
  nm text := left(trim(coalesce(p->>'name', '')), 120); code text := trim(coalesce(p->>'employee_code', ''));
  em text := nullif(lower(trim(coalesce(p->>'email', ''))), ''); uid uuid := nullif(p->>'user_id', '')::uuid;
begin
  if nm = '' then raise exception 'Enter the employee''s name'; end if;
  if code !~ '^[0-9]{1,20}$' then raise exception 'Employee ID must be numbers only (the time clock keypad has numbers)'; end if;
  if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The email doesn''t look right'; end if;
  if exists (select 1 from va_employees where school_id = sid and employee_code = code and id is distinct from eid) then raise exception 'Another employee already has that Employee ID'; end if;
  if uid is not null and not exists (select 1 from va_staff where user_id = uid and school_id = sid) then raise exception 'That login isn''t part of this school'; end if;
  if uid is not null and exists (select 1 from va_employees where user_id = uid and id is distinct from eid) then raise exception 'That login is already linked to another employee'; end if;
  if eid is null then
    insert into va_employees (school_id, name, email, employee_code, active, user_id, self_view)
    values (sid, nm, em, code, coalesce((p->>'active')::boolean, true), uid, coalesce((p->>'self_view')::boolean, true)) returning id into eid;
  else
    update va_employees set name = nm, email = em, employee_code = code, active = coalesce((p->>'active')::boolean, active), user_id = uid,
      self_view = coalesce((p->>'self_view')::boolean, self_view) where id = eid and school_id = sid;
    if not found then raise exception 'Employee not found'; end if;
  end if;
  return eid;
end $$;

-- Punches and edits for one employee (or everyone) between two dates, in the school's time zone
create or replace function public.va__emp_data(sid uuid, p_emp uuid, p_from date, p_to date) returns json
language sql stable security definer set search_path = public as $$
  with sc as (select * from va_schools where id = sid)
  select json_build_object(
    'employees', coalesce((select json_agg(json_build_object('id', e.id, 'name', e.name, 'email', e.email, 'employee_code', e.employee_code, 'active', e.active) order by e.name)
                   from va_employees e where e.school_id = sid and (p_emp is null or e.id = p_emp)), '[]'::json),
    'punches', coalesce((select json_agg(json_build_object('id', p.id, 'employee_id', p.employee_id, 'in_at', p.in_at, 'out_at', p.out_at, 'source', p.source,
                   'edits', (select json_agg(json_build_object('note', x.note, 'by_name', x.by_name, 'at', x.created_at, 'old_in', x.old_in, 'old_out', x.old_out) order by x.created_at)
                             from va_emp_punch_edits x where x.punch_id = p.id)) order by p.in_at)
                   from va_emp_punches p, sc where p.school_id = sid and (p_emp is null or p.employee_id = p_emp)
                    and (p.in_at at time zone sc.timezone)::date between p_from and p_to), '[]'::json));
$$;
revoke execute on function public.va__emp_data(uuid, uuid, date, date) from public, anon, authenticated;

create or replace function public.va_emp_hours(p_emp uuid, p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid; me record;
begin
  if p_to < p_from then raise exception 'The end date is before the start date'; end if;
  if p_to - p_from > 400 then raise exception 'Choose 400 days or less'; end if;
  if public.va_can('staff') then
    sid := public.va_my_school();
  else
    -- An employee looking at their own hours
    select * into me from va_employees where user_id = auth.uid() and active and self_view;
    if not found or p_emp is distinct from me.id then raise exception 'Your login doesn''t allow seeing these hours'; end if;
    sid := me.school_id;
  end if;
  return public.va__emp_data(sid, p_emp, p_from, p_to);
end $$;

-- The employee record linked to my login (for My hours)
create or replace function public.va_my_employee() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', e.id, 'name', e.name, 'employee_code', e.employee_code)
    from va_employees e join va_schools s on s.id = e.school_id
   where e.user_id = auth.uid() and e.active and e.self_view and coalesce((s.notice_settings->'emp'->>'on')::boolean, false)
   limit 1;
$$;

-- Fix a time entry or add missed time. The old times and the note are kept.
create or replace function public.va_emp_fix(p_punch uuid, p_emp uuid, p_in timestamptz, p_out timestamptz, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin(); pu record; nm text; pid uuid;
begin
  if trim(coalesce(p_note, '')) = '' then raise exception 'Add a note saying why'; end if;
  if p_in is null then raise exception 'Enter the clock-in time'; end if;
  if p_out is not null and p_out <= p_in then raise exception 'Clock-out must be after clock-in'; end if;
  if p_out is not null and p_out - p_in > interval '24 hours' then raise exception 'One entry can''t be longer than 24 hours'; end if;
  if p_in > now() + interval '5 minutes' then raise exception 'That time is in the future'; end if;
  select coalesce(name, username, email) into nm from va_staff where user_id = auth.uid();
  if p_punch is null then
    if not exists (select 1 from va_employees where id = p_emp and school_id = sid) then raise exception 'Employee not found'; end if;
    insert into va_emp_punches (school_id, employee_id, in_at, out_at, source, created_by) values (sid, p_emp, p_in, p_out, 'manual', auth.uid()) returning id into pid;
    insert into va_emp_punch_edits (school_id, punch_id, new_in, new_out, note, by_user, by_name) values (sid, pid, p_in, p_out, 'Added: ' || trim(p_note), auth.uid(), nm);
    return pid;
  end if;
  select * into pu from va_emp_punches where id = p_punch and school_id = sid for update;
  if not found then raise exception 'Time entry not found'; end if;
  update va_emp_punches set in_at = p_in, out_at = p_out where id = p_punch;
  insert into va_emp_punch_edits (school_id, punch_id, old_in, old_out, new_in, new_out, note, by_user, by_name) values (sid, p_punch, pu.in_at, pu.out_at, p_in, p_out, trim(p_note), auth.uid(), nm);
  return p_punch;
end $$;

-- ---------- Time clock ----------
-- Everything the clock needs to show a student's total hours the same way the student app does
create or replace function public.va__clock_student_data(stid uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'student', (select row_to_json(x) from (select id, first_name, last_name, starting_hours, start_date, class_id, status, status_date from va_students where id = stid) x),
    'pauses', coalesce((select json_agg(json_build_object('start_date', start_date, 'end_date', end_date, 'kind', kind)) from va_student_pauses where student_id = stid), '[]'::json),
    'moves', coalesce((select json_agg(json_build_object('from_class_id', from_class_id, 'to_class_id', to_class_id, 'effective_date', effective_date)) from va_class_moves where student_id = stid), '[]'::json),
    'excuses', coalesce((select json_agg(json_build_object('day', day, 'counts', counts)) from va_absence_excuses where student_id = stid), '[]'::json),
    'removals', coalesce((select json_agg(json_build_object('day', day, 'restored_at', restored_at)) from va_online_removals where student_id = stid), '[]'::json),
    'classes', coalesce((select json_agg(row_to_json(c)) from va_classes c where c.id in (select class_id from va_students where id = stid
                 union select from_class_id from va_class_moves where student_id = stid union select to_class_id from va_class_moves where student_id = stid)), '[]'::json),
    'school', (select json_build_object('timezone', timezone, 'required_hours', required_hours, 'absence_limit_hours', absence_limit_hours, 'semester_start', semester_start,
                 'semester_end', semester_end, 'closed_dates', closed_dates, 'breaks', breaks, 'online_hours_cap', online_hours_cap, 'grace_minutes', grace_minutes)
               from va_schools where id = (select school_id from va_students where id = stid)),
    'punches', coalesce((select json_agg(json_build_object('id', p.id, 'in_at', p.in_at, 'out_at', p.out_at, 'source', p.source) order by p.in_at)
                 from va_punches p where p.student_id = stid), '[]'::json),
    'worked', (with p as (select (pu.in_at at time zone sc.timezone)::date as d, extract(epoch from (coalesce(pu.out_at, now()) - pu.in_at)) / 60.0 as mins
                            from va_punches pu join va_schools sc on sc.id = pu.school_id where pu.student_id = stid),
                    days as (select d, sum(mins) as mins from p group by d)
               select coalesce(sum(greatest(0, dd.mins - case when c.lunch_mode = 'auto' and dd.mins > extract(epoch from (c.end_time - c.start_time)) / 120.0 then c.lunch_minutes else 0 end)), 0)
                 from days dd left join va_students st on st.id = stid left join va_classes c on c.id = st.class_id));
$$;
revoke execute on function public.va__clock_student_data(uuid) from public, anon, authenticated;

create or replace function public.va__emp_punch(sid uuid, e va_employees, t timestamptz, src text, actor uuid) returns json
language plpgsql security definer set search_path = public as $$
declare op record; last_out timestamptz; wait interval; sc record; act text;
begin
  select * into sc from va_schools where id = sid;
  wait := make_interval(secs => coalesce(sc.repeat_seconds, 15));
  -- An open entry older than 20 hours was a forgotten clock-out: leave it for the director to fix and start fresh
  select * into op from va_emp_punches where employee_id = e.id and out_at is null and in_at > t - interval '20 hours' order by in_at desc limit 1;
  if found then
    if t - op.in_at < wait then return json_build_object('kind', 'staff', 'action', 'in', 'duplicate', true, 'name', e.name, 'at', op.in_at); end if;
    if t < op.in_at then raise exception 'Clock-out time is before clock-in time'; end if;
    update va_emp_punches set out_at = t where id = op.id;
    act := 'out';
  else
    select max(out_at) into last_out from va_emp_punches where employee_id = e.id;
    if last_out is not null and t - last_out < wait and last_out - t < wait then
      return json_build_object('kind', 'staff', 'action', 'out', 'duplicate', true, 'name', e.name, 'at', last_out);
    end if;
    insert into va_emp_punches (school_id, employee_id, in_at, source, created_by) values (sid, e.id, t, src, actor);
    act := 'in';
  end if;
  return json_build_object('kind', 'staff', 'action', act, 'duplicate', false, 'name', e.name, 'at', t);
end $$;
revoke execute on function public.va__emp_punch(uuid, va_employees, timestamptz, text, uuid) from public, anon, authenticated;

-- One door for the keypad: an Employee ID clocks the employee, anything else is a student
create or replace function public.va__clock(sid uuid, p_code text, p_at timestamptz, actor uuid) returns json
language plpgsql security definer set search_path = public as $$
declare e va_employees; r json; stid uuid; sc record;
begin
  select * into sc from va_schools where id = sid;
  if coalesce((sc.notice_settings->'emp'->>'on')::boolean, false) then
    select * into e from va_employees where school_id = sid and employee_code = trim(p_code) and active;
    if found then
      if p_at is not null and (p_at > now() + interval '5 minutes' or p_at < now() - interval '72 hours') then raise exception 'Saved clock time is out of range'; end if;
      return public.va__emp_punch(sid, e, coalesce(p_at, now()), case when p_at is null then 'kiosk' else 'offline' end, actor);
    end if;
  end if;
  r := public.va__punch(sid, p_code, p_at, actor);
  select id into stid from va_students where school_id = sid and student_code = trim(p_code) and active;
  -- Hours for the card on the clock (live clock-ins only, not ones saved while offline)
  if p_at is null and stid is not null then
    return (r::jsonb || jsonb_build_object('kind', 'student', 'hours', public.va__clock_student_data(stid)::jsonb))::json;
  end if;
  return (r::jsonb || jsonb_build_object('kind', 'student'))::json;
end $$;
revoke execute on function public.va__clock(uuid, text, timestamptz, uuid) from public, anon, authenticated;

create or replace function public.va_station_punch(p_token uuid, p_code text, p_at timestamptz default null) returns json
language plpgsql security definer set search_path = public as $$
declare st va_stations := public.va__station(p_token);
begin
  return public.va__clock(st.school_id, p_code, p_at, null);
end $$;

create or replace function public.va_kiosk_punch(p_code text, p_at timestamptz default null) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.va_can('clock') then raise exception 'Your login doesn''t allow running the time clock'; end if;
  return public.va__clock(public.va_my_school(), p_code, p_at, auth.uid());
end $$;

-- The clock's offline list also knows employees, so it can show their name while the Wi-Fi is down
create or replace function public.va_station_roster(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare st va_stations := public.va__station(p_token); on_ boolean;
begin
  select coalesce((notice_settings->'emp'->>'on')::boolean, false) into on_ from va_schools where id = st.school_id;
  return coalesce((select json_agg(x) from (
      select json_build_object('id', id, 'first_name', first_name, 'last_name', last_name, 'student_code', student_code) as x from va_students where school_id = st.school_id and active
      union all
      select json_build_object('id', id, 'first_name', name, 'last_name', '', 'student_code', employee_code, 'staff', true) from va_employees where on_ and school_id = st.school_id and active
    ) q), '[]'::json);
end $$;

-- For the emailed PDF (called by the va-notify function)
create or replace function public.va_notify_emp_hours(p_caller uuid, p_emp uuid, p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid; sc record; d json;
begin
  select s.school_id into sid from va_staff s where s.user_id = p_caller and s.active and 'staff' = any(public.va_perms_of(p_caller));
  if sid is null then return null; end if;
  if not exists (select 1 from va_employees where id = p_emp and school_id = sid) then return null; end if;
  select * into sc from va_schools where id = sid;
  d := public.va__emp_data(sid, p_emp, p_from, p_to);
  return json_build_object('school', json_build_object('id', sc.id, 'name', sc.name, 'timezone', sc.timezone, 'notice_settings', sc.notice_settings),
    'employee', (d->'employees')->0, 'punches', d->'punches', 'from', p_from, 'to', p_to);
end $$;

revoke execute on function public.va__emp_admin() from public, anon;
revoke execute on function public.va_emp_settings(jsonb) from public, anon;
revoke execute on function public.va_emp_list() from public, anon;
revoke execute on function public.va_emp_save(jsonb) from public, anon;
revoke execute on function public.va_emp_hours(uuid, date, date) from public, anon;
revoke execute on function public.va_my_employee() from public, anon;
revoke execute on function public.va_emp_fix(uuid, uuid, timestamptz, timestamptz, text) from public, anon;
revoke execute on function public.va_notify_emp_hours(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.va__emp_admin() to authenticated;
grant execute on function public.va_emp_settings(jsonb) to authenticated;
grant execute on function public.va_emp_list() to authenticated;
grant execute on function public.va_emp_save(jsonb) to authenticated;
grant execute on function public.va_emp_hours(uuid, date, date) to authenticated;
grant execute on function public.va_my_employee() to authenticated;
grant execute on function public.va_emp_fix(uuid, uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.va_notify_emp_hours(uuid, uuid, date, date) to service_role;
grant execute on function public.va_station_punch(uuid, text, timestamptz) to anon, authenticated;
grant execute on function public.va_station_roster(uuid) to anon, authenticated;
grant execute on function public.va_kiosk_punch(text, timestamptz) to authenticated;

-- =====================================================================
-- Vono Academy: work schedule for employees, set hours and weekly limits
-- Run after update-employee-hours.sql.
-- =====================================================================

alter table public.va_employees add column if not exists set_hours boolean not null default false;   -- count scheduled hours only
alter table public.va_employees add column if not exists week_limit numeric;                         -- hours a week, optional

-- Regular week: one row per saved version. The newest version starting on or before a date applies.
-- days = {"1": ["07:45","16:00"], "3": [...]}  (0 = Sunday ... 6 = Saturday; a missing day = off)
create table if not exists public.va_emp_patterns (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  employee_id uuid not null references public.va_employees(id) on delete cascade,
  effective_from date not null,
  days jsonb not null default '{}'::jsonb,
  by_name text,
  created_at timestamptz not null default now()
);
create unique index if not exists va_emp_patterns_uq on public.va_emp_patterns (employee_id, effective_from);

-- One day different from the regular week
create table if not exists public.va_emp_day_changes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  employee_id uuid not null references public.va_employees(id) on delete cascade,
  day date not null,
  working boolean not null,
  start_time time, end_time time,
  note text, by_name text,
  created_at timestamptz not null default now()
);
create unique index if not exists va_emp_day_changes_uq on public.va_emp_day_changes (employee_id, day);

alter table public.va_emp_patterns enable row level security;
alter table public.va_emp_day_changes enable row level security;

-- Employee save now includes set hours and the weekly limit
create or replace function public.va_emp_save(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin(); eid uuid := nullif(p->>'id', '')::uuid;
  nm text := left(trim(coalesce(p->>'name', '')), 120); code text := trim(coalesce(p->>'employee_code', ''));
  em text := nullif(lower(trim(coalesce(p->>'email', ''))), ''); uid uuid := nullif(p->>'user_id', '')::uuid;
  lim numeric := nullif(p->>'week_limit', '')::numeric;
begin
  if nm = '' then raise exception 'Enter the employee''s name'; end if;
  if code !~ '^[0-9]{1,20}$' then raise exception 'Employee ID must be numbers only (the time clock keypad has numbers)'; end if;
  if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The email doesn''t look right'; end if;
  if lim is not null and (lim <= 0 or lim > 168) then raise exception 'The weekly limit must be between 1 and 168 hours'; end if;
  if exists (select 1 from va_employees where school_id = sid and employee_code = code and id is distinct from eid) then raise exception 'Another employee already has that Employee ID'; end if;
  if uid is not null and not exists (select 1 from va_staff where user_id = uid and school_id = sid) then raise exception 'That login isn''t part of this school'; end if;
  if uid is not null and exists (select 1 from va_employees where user_id = uid and id is distinct from eid) then raise exception 'That login is already linked to another employee'; end if;
  if eid is null then
    insert into va_employees (school_id, name, email, employee_code, active, user_id, self_view, set_hours, week_limit)
    values (sid, nm, em, code, coalesce((p->>'active')::boolean, true), uid, coalesce((p->>'self_view')::boolean, true), coalesce((p->>'set_hours')::boolean, false), lim) returning id into eid;
  else
    update va_employees set name = nm, email = em, employee_code = code, active = coalesce((p->>'active')::boolean, active), user_id = uid,
      self_view = coalesce((p->>'self_view')::boolean, self_view), set_hours = coalesce((p->>'set_hours')::boolean, set_hours), week_limit = lim
     where id = eid and school_id = sid;
    if not found then raise exception 'Employee not found'; end if;
  end if;
  return eid;
end $$;

create or replace function public.va_emp_list() returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin();
begin
  return coalesce((select json_agg(json_build_object('id', e.id, 'name', e.name, 'email', e.email, 'employee_code', e.employee_code, 'active', e.active,
      'user_id', e.user_id, 'self_view', e.self_view, 'set_hours', e.set_hours, 'week_limit', e.week_limit,
      'login_name', (select coalesce(s.name, s.username) from va_staff s where s.user_id = e.user_id),
      'clocked_in', (select p.in_at from va_emp_punches p where p.employee_id = e.id and p.out_at is null and p.in_at > now() - interval '20 hours' order by p.in_at desc limit 1))
    order by e.active desc, e.name) from va_employees e where e.school_id = sid), '[]'::json);
end $$;

create or replace function public.va__emp_sched(sid uuid, p_emp uuid, p_from date, p_to date) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'patterns', coalesce((select json_agg(json_build_object('employee_id', employee_id, 'effective_from', effective_from, 'days', days) order by effective_from)
                  from va_emp_patterns where school_id = sid and (p_emp is null or employee_id = p_emp) and effective_from <= p_to), '[]'::json),
    'changes', coalesce((select json_agg(json_build_object('employee_id', employee_id, 'day', day, 'working', working, 'start', to_char(start_time, 'HH24:MI'), 'end', to_char(end_time, 'HH24:MI'), 'note', note, 'by_name', by_name))
                  from va_emp_day_changes where school_id = sid and (p_emp is null or employee_id = p_emp) and day between p_from and p_to), '[]'::json),
    'closed', (select closed_dates from va_schools where id = sid),
    'grace', (select grace_minutes from va_schools where id = sid));
$$;
revoke execute on function public.va__emp_sched(uuid, uuid, date, date) from public, anon, authenticated;

-- Report data now carries each employee's settings and their schedule
create or replace function public.va__emp_data(sid uuid, p_emp uuid, p_from date, p_to date) returns json
language sql stable security definer set search_path = public as $$
  with sc as (select * from va_schools where id = sid)
  select json_build_object(
    'employees', coalesce((select json_agg(json_build_object('id', e.id, 'name', e.name, 'email', e.email, 'employee_code', e.employee_code, 'active', e.active, 'set_hours', e.set_hours, 'week_limit', e.week_limit) order by e.name)
                   from va_employees e where e.school_id = sid and (p_emp is null or e.id = p_emp)), '[]'::json),
    'punches', coalesce((select json_agg(json_build_object('id', p.id, 'employee_id', p.employee_id, 'in_at', p.in_at, 'out_at', p.out_at, 'source', p.source,
                   'edits', (select json_agg(json_build_object('note', x.note, 'by_name', x.by_name, 'at', x.created_at, 'old_in', x.old_in, 'old_out', x.old_out) order by x.created_at)
                             from va_emp_punch_edits x where x.punch_id = p.id)) order by p.in_at)
                   from va_emp_punches p, sc where p.school_id = sid and (p_emp is null or p.employee_id = p_emp)
                    and (p.in_at at time zone sc.timezone)::date between p_from and p_to), '[]'::json),
    'schedule', public.va__emp_sched(sid, p_emp, p_from, p_to));
$$;
revoke execute on function public.va__emp_data(uuid, uuid, date, date) from public, anon, authenticated;

-- The team schedule: staff with "Staff and logins", or any employee linked to their login
create or replace function public.va_emp_schedule(p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid; me record;
begin
  if p_to < p_from or p_to - p_from > 120 then raise exception 'Choose 120 days or less'; end if;
  if public.va_can('staff') then sid := public.va_my_school();
  else
    select e.* into me from va_employees e join va_schools s on s.id = e.school_id
     where e.user_id = auth.uid() and e.active and coalesce((s.notice_settings->'emp'->>'on')::boolean, false);
    if not found then raise exception 'Your login doesn''t allow seeing the work schedule'; end if;
    sid := me.school_id;
  end if;
  return (public.va__emp_sched(sid, null, p_from, p_to)::jsonb || jsonb_build_object(
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'set_hours', e.set_hours, 'week_limit', e.week_limit, 'me', e.user_id = auth.uid()) order by e.name)
                   from va_employees e where e.school_id = sid and e.active), '[]'::jsonb),
    'can_edit', public.va_can('staff')))::json;
end $$;

-- Save a regular week starting on a date
create or replace function public.va_emp_pattern_save(p_emp uuid, p_from date, p_days jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin(); k text; v jsonb; clean jsonb := '{}'::jsonb; nm text;
begin
  if not exists (select 1 from va_employees where id = p_emp and school_id = sid) then raise exception 'Employee not found'; end if;
  if p_from is null then raise exception 'Choose the date it starts'; end if;
  for k, v in select * from jsonb_each(coalesce(p_days, '{}'::jsonb)) loop
    if k !~ '^[0-6]$' then continue; end if;
    if (v->>0)::time >= (v->>1)::time then raise exception 'On each working day the end time must be after the start time'; end if;
    clean := clean || jsonb_build_object(k, jsonb_build_array(to_char((v->>0)::time, 'HH24:MI'), to_char((v->>1)::time, 'HH24:MI')));
  end loop;
  select coalesce(name, username) into nm from va_staff where user_id = auth.uid();
  insert into va_emp_patterns (school_id, employee_id, effective_from, days, by_name) values (sid, p_emp, p_from, clean, nm)
  on conflict (employee_id, effective_from) do update set days = excluded.days, by_name = excluded.by_name, created_at = now();
end $$;

-- Change one day, or put it back to the regular week (p_reset)
create or replace function public.va_emp_day_set(p_emp uuid, p_day date, p_working boolean, p_start time, p_end time, p_note text, p_reset boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__emp_admin(); nm text;
begin
  if not exists (select 1 from va_employees where id = p_emp and school_id = sid) then raise exception 'Employee not found'; end if;
  if p_reset then delete from va_emp_day_changes where employee_id = p_emp and day = p_day; return; end if;
  if p_working and (p_start is null or p_end is null or p_end <= p_start) then raise exception 'Enter a start time and an end time after it'; end if;
  select coalesce(name, username) into nm from va_staff where user_id = auth.uid();
  insert into va_emp_day_changes (school_id, employee_id, day, working, start_time, end_time, note, by_name)
  values (sid, p_emp, p_day, p_working, case when p_working then p_start end, case when p_working then p_end end, nullif(trim(coalesce(p_note, '')), ''), nm)
  on conflict (employee_id, day) do update set working = excluded.working, start_time = excluded.start_time, end_time = excluded.end_time, note = excluded.note, by_name = excluded.by_name, created_at = now();
end $$;

revoke execute on function public.va_emp_schedule(date, date) from public, anon;
revoke execute on function public.va_emp_pattern_save(uuid, date, jsonb) from public, anon;
revoke execute on function public.va_emp_day_set(uuid, date, boolean, time, time, text, boolean) from public, anon;
grant execute on function public.va_emp_schedule(date, date) to authenticated;
grant execute on function public.va_emp_pattern_save(uuid, date, jsonb) to authenticated;
grant execute on function public.va_emp_day_set(uuid, date, boolean, time, time, text, boolean) to authenticated;
grant execute on function public.va_emp_save(jsonb) to authenticated;
grant execute on function public.va_emp_list() to authenticated;

-- The emailed PDF gets the schedule too
create or replace function public.va_notify_emp_hours(p_caller uuid, p_emp uuid, p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid; sc record; d json;
begin
  select s.school_id into sid from va_staff s where s.user_id = p_caller and s.active and 'staff' = any(public.va_perms_of(p_caller));
  if sid is null then return null; end if;
  if not exists (select 1 from va_employees where id = p_emp and school_id = sid) then return null; end if;
  select * into sc from va_schools where id = sid;
  d := public.va__emp_data(sid, p_emp, p_from, p_to);
  return json_build_object('school', json_build_object('id', sc.id, 'name', sc.name, 'timezone', sc.timezone, 'notice_settings', sc.notice_settings),
    'employee', (d->'employees')->0, 'punches', d->'punches', 'schedule', d->'schedule', 'from', p_from, 'to', p_to);
end $$;
revoke execute on function public.va_notify_emp_hours(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.va_notify_emp_hours(uuid, uuid, date, date) to service_role;

-- Work schedule: school breaks (date ranges) now count as closed days for every employee
create or replace function public.va__emp_sched(sid uuid, p_emp uuid, p_from date, p_to date) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'patterns', coalesce((select json_agg(json_build_object('employee_id', employee_id, 'effective_from', effective_from, 'days', days) order by effective_from)
                  from va_emp_patterns where school_id = sid and (p_emp is null or employee_id = p_emp) and effective_from <= p_to), '[]'::json),
    'changes', coalesce((select json_agg(json_build_object('employee_id', employee_id, 'day', day, 'working', working, 'start', to_char(start_time, 'HH24:MI'), 'end', to_char(end_time, 'HH24:MI'), 'note', note, 'by_name', by_name))
                  from va_emp_day_changes where school_id = sid and (p_emp is null or employee_id = p_emp) and day between p_from and p_to), '[]'::json),
    'closed', coalesce((select json_agg(distinct d order by d) from (
                  select to_char(x::date, 'YYYY-MM-DD') d
                    from va_schools s, unnest(coalesce(s.closed_dates, '{}')) x
                   where s.id = sid
                  union
                  select to_char(g::date, 'YYYY-MM-DD')
                    from va_schools s, jsonb_array_elements(coalesce(s.breaks, '[]'::jsonb)) b,
                         generate_series(greatest((b->>'start')::date, p_from), least(coalesce(nullif(b->>'end', ''), b->>'start')::date, p_to), interval '1 day') g
                   where s.id = sid) z), '[]'::json),
    'grace', (select grace_minutes from va_schools where id = sid));
$$;
revoke execute on function public.va__emp_sched(uuid, uuid, date, date) from public, anon, authenticated;

-- Prospective (pre-registered) students: saved before their first day, not on the roster or the time clock
alter table public.va_students drop constraint if exists va_students_status_ck;
alter table public.va_students add constraint va_students_status_ck check (status in ('enrolled','prospective','graduated','dropped','withdrew','transferred','leave'));

-- Make a prospective student active: their first day of class and time clock ID
create or replace function public.va_student_activate(p_student uuid, p_start date, p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare s record; c text := trim(coalesce(p_code, ''));
begin
  if not public.va_can('students_edit') then raise exception 'Your login doesn''t allow adding or editing students'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if s.status <> 'prospective' then raise exception 'This student is already active'; end if;
  if p_start is null then raise exception 'Enter the first day of class'; end if;
  if c = '' then raise exception 'Enter the student ID'; end if;
  update va_students set status = 'enrolled', active = true, start_date = p_start, student_code = c, status_date = null, status_note = null where id = s.id;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), 'Made active · first day of class ' || to_char(p_start, 'Mon FMDD, YYYY'));
end $$;

-- A prospective student who never started: moves to Dropped / left, record kept
create or replace function public.va_student_didnt_start(p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s record; d date := current_date;
begin
  if not public.va_can('students_inactive') then raise exception 'Your login doesn''t allow changing a student''s status'; end if;
  select * into s from va_students where id = p_student and school_id = public.va_my_school();
  if not found then raise exception 'Student not found'; end if;
  if s.status <> 'prospective' then raise exception 'Only a prospective student can be marked as didn''t start'; end if;
  -- No hours or absences expected from their planned start on
  insert into va_student_pauses (school_id, student_id, kind, start_date, note, created_by_name)
  values (s.school_id, s.id, 'left', least(s.start_date, d), 'Didn''t start', public.va__my_name());
  update va_students set status = 'dropped', status_date = d, status_note = 'Didn''t start', active = false where id = s.id;
  insert into va_student_log (school_id, student_id, by_name, what)
  values (s.school_id, s.id, public.va__my_name(), 'Didn''t start · moved to Dropped on ' || to_char(d, 'Mon FMDD, YYYY'));
end $$;

revoke execute on function public.va_student_activate(uuid, date, text) from public, anon;
grant execute on function public.va_student_activate(uuid, date, text) to authenticated;
revoke execute on function public.va_student_didnt_start(uuid) from public, anon;
grant execute on function public.va_student_didnt_start(uuid) to authenticated;

-- Time clock: a prospective student's ID says "Not active yet"
create or replace function public.va__clock(sid uuid, p_code text, p_at timestamptz, actor uuid) returns json
language plpgsql security definer set search_path = public as $$
declare e va_employees; r json; stid uuid; sc record;
begin
  select * into sc from va_schools where id = sid;
  if coalesce((sc.notice_settings->'emp'->>'on')::boolean, false) then
    select * into e from va_employees where school_id = sid and employee_code = trim(p_code) and active;
    if found then
      if p_at is not null and (p_at > now() + interval '5 minutes' or p_at < now() - interval '72 hours') then raise exception 'Saved clock time is out of range'; end if;
      return public.va__emp_punch(sid, e, coalesce(p_at, now()), case when p_at is null then 'kiosk' else 'offline' end, actor);
    end if;
  end if;
  if exists (select 1 from va_students where school_id = sid and student_code = trim(p_code) and status = 'prospective') then
    raise exception 'Not active yet. See the front desk.';
  end if;
  r := public.va__punch(sid, p_code, p_at, actor);
  select id into stid from va_students where school_id = sid and student_code = trim(p_code) and active;
  -- Hours for the card on the clock (live clock-ins only, not ones saved while offline)
  if p_at is null and stid is not null then
    return (r::jsonb || jsonb_build_object('kind', 'student', 'hours', public.va__clock_student_data(stid)::jsonb))::json;
  end if;
  return (r::jsonb || jsonb_build_object('kind', 'student'))::json;
end $$;
revoke execute on function public.va__clock(uuid, text, timestamptz, uuid) from public, anon, authenticated;

-- =====================================================================
-- Multiple programs under one account (update-programs.sql)
-- Every school is a program inside an account. A school with one program works exactly as before.
-- Staff logins can belong to more than one program; va_staff always holds the program they're looking at now.

create table if not exists public.va_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
alter table public.va_accounts enable row level security;
alter table public.va_schools add column if not exists account_id uuid references public.va_accounts(id);

-- Each existing school gets its own account
do $$
declare r record; a uuid;
begin
  for r in select id, name from public.va_schools where account_id is null loop
    insert into public.va_accounts (name) values (r.name) returning id into a;
    update public.va_schools set account_id = a where id = r.id;
  end loop;
end $$;

-- A new school starts in its own account
create or replace function public.va__school_account() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.account_id is null then
    insert into va_accounts (name) values (new.name) returning id into new.account_id;
  end if;
  return new;
end $$;
drop trigger if exists va_schools_account on public.va_schools;
create trigger va_schools_account before insert on public.va_schools for each row execute function public.va__school_account();
revoke execute on function public.va__school_account() from public, anon, authenticated;

-- Which programs each staff login belongs to, with its access in each
create table if not exists public.va_staff_programs (
  user_id uuid not null references auth.users(id) on delete cascade,
  school_id uuid not null references public.va_schools(id) on delete cascade,
  role text not null default 'instructor' check (role in ('director','instructor')),
  perms text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id, school_id)
);
alter table public.va_staff_programs enable row level security;
insert into public.va_staff_programs (user_id, school_id, role, perms, active, created_at)
select user_id, school_id, role, perms, active, created_at from public.va_staff
on conflict (user_id, school_id) do nothing;

-- A new login is a member of the program it was made in
create or replace function public.va__staff_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into va_staff_programs (user_id, school_id, role, perms, active)
  values (new.user_id, new.school_id, new.role, new.perms, new.active)
  on conflict (user_id, school_id) do nothing;
  return new;
end $$;
drop trigger if exists va_staff_member on public.va_staff;
create trigger va_staff_member after insert on public.va_staff for each row execute function public.va__staff_member();
revoke execute on function public.va__staff_member() from public, anon, authenticated;

-- Point a login at a program it can use: the one it's on if still allowed, otherwise its first open program
create or replace function public.va__staff_sync(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cur record; m record;
begin
  select * into cur from va_staff where user_id = p_user;
  if not found then return; end if;
  select mp.* into m from va_staff_programs mp join va_schools s on s.id = mp.school_id
   where mp.user_id = p_user and mp.school_id = cur.school_id and mp.active and s.active;
  if not found then
    select mp.* into m from va_staff_programs mp join va_schools s on s.id = mp.school_id
     where mp.user_id = p_user and mp.active and s.active order by mp.created_at limit 1;
  end if;
  if not found then
    -- No open program: keep the program it's on and mirror that membership (or turn the login off)
    select * into m from va_staff_programs where user_id = p_user and school_id = cur.school_id;
    if found then update va_staff set role = m.role, perms = m.perms, active = m.active where user_id = p_user;
    else update va_staff set active = false where user_id = p_user; end if;
    return;
  end if;
  update va_staff set school_id = m.school_id, role = m.role, perms = m.perms, active = true where user_id = p_user
    and (school_id, role, perms, active) is distinct from (m.school_id, m.role, m.perms, true);
end $$;
revoke execute on function public.va__staff_sync(uuid) from public, anon, authenticated;

-- Is this user a staff member of that program?
create or replace function public.va__member(p_user uuid, p_school uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_staff_programs where user_id = p_user and school_id = p_school);
$$;
revoke execute on function public.va__member(uuid, uuid) from public, anon, authenticated;

-- Programs the caller can manage logins in (Staff access there)
create or replace function public.va__managed_programs(p_user uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select mp.school_id from va_staff_programs mp join va_schools s on s.id = mp.school_id
   where mp.user_id = p_user and mp.active and s.active and (mp.role = 'director' or 'staff' = any(mp.perms))
     and s.account_id = (select c.account_id from va_staff st join va_schools c on c.id = st.school_id where st.user_id = p_user);
$$;
revoke execute on function public.va__managed_programs(uuid) from public, anon, authenticated;

-- Does the caller manage every program this login belongs to? (needed to reset its password or rename it)
create or replace function public.va__manages_all(p_caller uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_caller = p_target
      or exists (select 1 from va_owners where user_id = p_caller)
      or not exists (select 1 from va_staff_programs t where t.user_id = p_target
                       and t.school_id not in (select public.va__managed_programs(p_caller)));
$$;
revoke execute on function public.va__manages_all(uuid, uuid) from public, anon, authenticated;

-- The menu's program switch: my programs, and which one I'm on
create or replace function public.va_my_programs() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'current', s.id = st.school_id,
           'manage', (mp.role = 'director' or 'staff' = any(mp.perms))) order by s.name), '[]'::json)
    from va_staff st join va_staff_programs mp on mp.user_id = st.user_id
    join va_schools s on s.id = mp.school_id
   where st.user_id = auth.uid() and mp.active and s.active;
$$;

create or replace function public.va_switch_program(p_school uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select mp.* into m from va_staff_programs mp join va_schools s on s.id = mp.school_id
   where mp.user_id = auth.uid() and mp.school_id = p_school and mp.active and s.active;
  if not found then raise exception 'You don''t have access to that program'; end if;
  update va_staff set school_id = m.school_id, role = m.role, perms = m.perms, active = true where user_id = auth.uid();
end $$;

-- Staff page: everyone in this program, with the programs they belong to
create or replace function public.va_staff_list() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_can('staff') then coalesce((
    select json_agg(json_build_object('user_id', s.user_id, 'name', s.name, 'username', s.username, 'role', mp.role,
      'perms', case when mp.role = 'director' then '{}'::text[] else mp.perms end, 'active', mp.active, 'must_change', s.must_change, 'last_sign_in', s.last_sign_in,
      'locked', s.locked_at is not null, 'locked_at', s.locked_at,
      'manage_all', public.va__manages_all(auth.uid(), s.user_id),
      'programs', (select coalesce(json_agg(json_build_object('id', o.school_id, 'name', c.name, 'role', o.role) order by c.name), '[]'::json)
                     from va_staff_programs o join va_schools c on c.id = o.school_id
                    where o.user_id = s.user_id and c.account_id = (select account_id from va_schools where id = public.va_my_school()))) order by mp.created_at)
      from va_staff_programs mp join va_staff s on s.user_id = mp.user_id
     where mp.school_id = public.va_my_school()), '[]'::json) end;
$$;

create or replace function public.va_staff_update(p_user uuid, p_name text, p_username text, p_perms text[]) returns void
language plpgsql security definer set search_path = public as $$
declare m record; u text; sid uuid := public.va_my_school();
begin
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing logins'; end if;
  select * into m from va_staff_programs where user_id = p_user and school_id = sid;
  if not found then raise exception 'Login not found'; end if;
  u := public.va__username_ok(p_username);
  if public.va__username_taken(u, p_user) then raise exception 'That username is taken. Try another.'; end if;
  if p_user = auth.uid() and m.role <> 'director' and not ('staff' = any(p_perms)) then
    raise exception 'You can''t remove your own access to Staff, or you''d be locked out';
  end if;
  if not public.va__manages_all(auth.uid(), p_user)
     and (u is distinct from (select username from va_staff where user_id = p_user)
          or nullif(trim(coalesce(p_name, '')), '') is distinct from (select name from va_staff where user_id = p_user)) then
    raise exception 'This login also belongs to a program you don''t manage, so you can change its access here but not its name or username';
  end if;
  update va_staff set name = nullif(trim(coalesce(p_name, '')), ''), username = u where user_id = p_user;
  if m.role <> 'director' then
    update va_staff_programs set perms = coalesce(p_perms, '{}') where user_id = p_user and school_id = sid;
  end if;
  perform public.va__staff_sync(p_user);
  -- The mirror follows the program the login is on
  update va_staff st set perms = mp.perms, role = mp.role from va_staff_programs mp
   where st.user_id = p_user and mp.user_id = p_user and mp.school_id = st.school_id;
end $$;

-- Turn a login on or off in this program
create or replace function public.va_staff_set_active(p_user uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing logins'; end if;
  if p_user = auth.uid() then raise exception 'You can''t turn off your own login'; end if;
  select * into m from va_staff_programs where user_id = p_user and school_id = public.va_my_school();
  if not found then raise exception 'Login not found'; end if;
  if m.role = 'director' and not p_active then raise exception 'The director''s login can''t be turned off'; end if;
  update va_staff_programs set active = p_active where user_id = p_user and school_id = m.school_id;
  perform public.va__staff_sync(p_user);
end $$;

-- Which programs a login belongs to (only the programs the caller manages are changed).
-- Programs added get p_perms; programs left out are removed. A login always keeps at least one program.
create or replace function public.va_staff_set_programs(p_user uuid, p_schools uuid[], p_perms text[]) returns void
language plpgsql security definer set search_path = public as $$
declare mine uuid[]; one uuid;
begin
  if not public.va_can('staff') then raise exception 'Your login doesn''t allow managing logins'; end if;
  if not exists (select 1 from va_staff_programs where user_id = p_user and school_id = public.va_my_school()) then raise exception 'Login not found'; end if;
  select array_agg(id) into mine from public.va__managed_programs(auth.uid()) id;
  if coalesce(array_length(p_schools, 1), 0) = 0 then raise exception 'Choose at least one program'; end if;
  foreach one in array p_schools loop
    if not (one = any(mine)) then raise exception 'You can''t give access to a program you don''t manage'; end if;
  end loop;
  -- Add or update
  insert into va_staff_programs (user_id, school_id, role, perms, active)
  select p_user, u.sid, 'instructor', coalesce(p_perms, '{}'), true from unnest(p_schools) as u(sid)
  on conflict (user_id, school_id) do update set perms = case when va_staff_programs.role = 'director' then va_staff_programs.perms else excluded.perms end;
  -- Remove from managed programs not chosen (never a director's own program, never the caller's own)
  delete from va_staff_programs
   where user_id = p_user and school_id = any(mine) and not (school_id = any(p_schools)) and role <> 'director' and user_id <> auth.uid();
  if not exists (select 1 from va_staff_programs where user_id = p_user) then raise exception 'A login needs at least one program'; end if;
  perform public.va__staff_sync(p_user);
  update va_staff st set perms = mp.perms, role = mp.role from va_staff_programs mp
   where st.user_id = p_user and mp.user_id = p_user and mp.school_id = st.school_id;
end $$;

-- Reset password and unlock: the login must belong to a program the caller manages
create or replace function public.va_staff_target_ok(p_caller uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from va_owners where user_id = p_caller)
      or (exists (select 1 from va_staff_programs t where t.user_id = p_target and t.school_id = public.va_admin_school(p_caller))
          and public.va__manages_all(p_caller, p_target));
$$;

create or replace function public.va_unlock_login(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if exists (select 1 from va_staff where user_id = p_user) then
    if not (public.va_is_owner() or (public.va__member(p_user, public.va_my_school()) and public.va_can('staff'))) then
      raise exception 'Your login doesn''t allow unlocking staff logins';
    end if;
    update va_staff set failed_attempts = 0, locked_at = null where user_id = p_user;
    return;
  end if;
  select user_id, school_id into t from va_students where user_id = p_user limit 1;
  if found then
    if not (t.school_id = public.va_my_school() and public.va_can('students_edit')) then
      raise exception 'Your login doesn''t allow unlocking students';
    end if;
    update va_students set failed_attempts = 0, locked_at = null where user_id = p_user;
    return;
  end if;
  raise exception 'Login not found';
end $$;

create or replace function public.va_locked_count() returns json
language sql stable security definer set search_path = public as $$
  select case when public.va_is_staff() then json_build_object(
    'staff', (select count(*) from va_staff s join va_staff_programs mp on mp.user_id = s.user_id where mp.school_id = public.va_my_school() and s.locked_at is not null),
    'students', (select count(*) from va_students where school_id = public.va_my_school() and locked_at is not null)) end;
$$;

-- My employee record: the one in the program I'm on first
create or replace function public.va_my_employee() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', e.id, 'name', e.name, 'employee_code', e.employee_code)
    from va_employees e join va_schools s on s.id = e.school_id
   where e.user_id = auth.uid() and e.active and e.self_view and coalesce((s.notice_settings->'emp'->>'on')::boolean, false)
   order by (e.school_id = public.va_my_school()) desc
   limit 1;
$$;

-- Student IDs are unique across every program in the account
create or replace function public.va__code_clash() returns trigger
language plpgsql security definer set search_path = public as $$
declare acc uuid := (select account_id from va_schools where id = new.school_id);
begin
  if tg_table_name = 'va_students' then
    if exists (select 1 from va_employees where school_id = new.school_id and employee_code = trim(new.student_code)) then
      raise exception 'That student ID is already an Employee ID. Choose another.';
    end if;
    if exists (select 1 from va_students s join va_schools c on c.id = s.school_id
                where c.account_id = acc and s.school_id <> new.school_id and s.student_code = trim(new.student_code)) then
      raise exception 'Another program in this school already uses that student ID. Choose another.';
    end if;
  else
    if exists (select 1 from va_students where school_id = new.school_id and student_code = trim(new.employee_code)) then
      raise exception 'That Employee ID is already a student ID. Choose another.';
    end if;
  end if;
  return new;
end $$;

-- ---------- Billing: Enrolled + On leave, and the highest count each month ----------
create table if not exists public.va_billing_counts (
  school_id uuid not null references public.va_schools(id) on delete cascade,
  day date not null,
  n int not null,
  primary key (school_id, day)
);
alter table public.va_billing_counts enable row level security;

create or replace function public.va__billable(p_school uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from va_students where school_id = p_school and status in ('enrolled', 'leave');
$$;

create or replace function public.va__billing_note(p_school uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone coalesce((select timezone from va_schools where id = p_school), 'America/New_York'))::date;
begin
  insert into va_billing_counts (school_id, day, n) values (p_school, d, public.va__billable(p_school))
  on conflict (school_id, day) do update set n = greatest(va_billing_counts.n, excluded.n);
end $$;

create or replace function public.va__billing_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform public.va__billing_note(old.school_id); return old; end if;
  perform public.va__billing_note(new.school_id);
  if tg_op = 'UPDATE' and old.school_id <> new.school_id then perform public.va__billing_note(old.school_id); end if;
  return new;
end $$;
drop trigger if exists va_students_billing on public.va_students;
create trigger va_students_billing after insert or delete or update of status, school_id on public.va_students
  for each row execute function public.va__billing_trg();

-- The highest count so far this month (the count carried in from last month counts too)
create or replace function public.va__billing_high(p_school uuid) returns int
language sql stable security definer set search_path = public as $$
  with t as (select (now() at time zone coalesce(timezone, 'America/New_York'))::date as d from va_schools where id = p_school)
  select greatest(
    public.va__billable(p_school),
    coalesce((select max(n) from va_billing_counts b, t where b.school_id = p_school and b.day >= date_trunc('month', t.d)::date), 0),
    coalesce((select n from va_billing_counts b, t where b.school_id = p_school and b.day < date_trunc('month', t.d)::date order by b.day desc limit 1), 0));
$$;
revoke execute on function public.va__billable(uuid) from public, anon, authenticated;
revoke execute on function public.va__billing_note(uuid) from public, anon, authenticated;
revoke execute on function public.va__billing_trg() from public, anon, authenticated;
revoke execute on function public.va__billing_high(uuid) from public, anon, authenticated;
do $$ declare r record; begin for r in select id from public.va_schools loop perform public.va__billing_note(r.id); end loop; end $$;

-- ---------- Owner ----------
create or replace function public.va_owner_schools() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  return coalesce((select json_agg(x order by x.account_name, x.name) from (
    select c.id, c.name, c.short_name, c.street, c.city, c.state, c.zip, c.timezone, c.active, c.created_at,
      c.account_id, a.name as account_name, (select count(*) from va_schools z where z.account_id = c.account_id) as programs,
      public.va__billable(c.id) as billable, public.va__billing_high(c.id) as billable_high,
      (select count(*) from va_students s where s.school_id = c.id and s.active) as students,
      (select count(*) from va_students s where s.school_id = c.id and not s.active) as inactive_students,
      (select count(*) from va_staff_programs s where s.school_id = c.id and s.active) as staff,
      (select count(*) from va_staff_programs s where s.school_id = c.id and not s.active) as staff_off,
      (select count(*) from va_classes k where k.school_id = c.id) as classes,
      greatest((select max(s.last_sign_in) from va_staff s join va_staff_programs mp on mp.user_id = s.user_id where mp.school_id = c.id),
               (select max(in_at) from va_punches p where p.school_id = c.id)) as last_activity,
      (select json_build_object('reason', g.reason, 'by', g.granted_by_name, 'ends_at', g.ends_at) from va_support_grants g
        where g.school_id = c.id and g.ended_early_at is null and g.ends_at > now() order by g.granted_at desc limit 1) as support,
      (select json_agg(json_build_object('user_id', s.user_id, 'name', s.name, 'username', s.username, 'last_sign_in', s.last_sign_in,
              'locked', s.locked_at is not null, 'locked_at', s.locked_at, 'must_change', s.must_change, 'active', mp.active) order by mp.created_at)
         from va_staff_programs mp join va_staff s on s.user_id = mp.user_id where mp.school_id = c.id and mp.role = 'director') as admins,
      to_json(n) as notes
    from va_schools c join va_accounts a on a.id = c.account_id left join va_school_notes n on n.school_id = c.id) x), '[]'::json);
end $$;

create or replace function public.va_owner_rename_account(p_account uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the account name'; end if;
  update va_accounts set name = trim(p_name) where id = p_account;
  if not found then raise exception 'Account not found'; end if;
end $$;

-- A school just set up becomes a program in an existing account.
-- The account's directors get full access to it, so they see it in their program switch.
create or replace function public.va_owner_join_account(p_school uuid, p_account uuid) returns void
language plpgsql security definer set search_path = public as $$
declare old uuid;
begin
  perform public.va__require_owner();
  if not exists (select 1 from va_accounts where id = p_account) then raise exception 'Account not found'; end if;
  select account_id into old from va_schools where id = p_school;
  if not found then raise exception 'Program not found'; end if;
  if old = p_account then return; end if;
  if exists (select 1 from va_students where school_id = p_school) then raise exception 'Only a new, empty program can be added to an account'; end if;
  update va_schools set account_id = p_account where id = p_school;
  if not exists (select 1 from va_schools where account_id = old) then delete from va_accounts where id = old; end if;
  insert into va_staff_programs (user_id, school_id, role, perms, active)
  select distinct mp.user_id, p_school, 'director', '{}'::text[], true
    from va_staff_programs mp join va_schools s on s.id = mp.school_id
   where s.account_id = p_account and s.id <> p_school and mp.role = 'director' and mp.active
  on conflict (user_id, school_id) do nothing;
end $$;

create or replace function public.va_owner_school_counts(p_school uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.va__require_owner();
  return json_build_object(
    'students', (select count(*) from va_students where school_id = p_school),
    'classes', (select count(*) from va_classes where school_id = p_school),
    'semesters', (select count(*) from va_semesters where school_id = p_school),
    'staff', (select coalesce(json_agg(coalesce(nullif(s.username, ''), s.name) order by mp.created_at), '[]'::json)
                from va_staff_programs mp join va_staff s on s.user_id = mp.user_id where mp.school_id = p_school));
end $$;

-- Delete a program for good. Logins that belong only to it are deleted; logins in other programs just lose it.
create or replace function public.va_owner_delete_school(p_school uuid, p_confirm_name text) returns void
language plpgsql security definer set search_path = public as $$
declare sc record; r record;
begin
  perform public.va__require_owner();
  select * into sc from va_schools where id = p_school;
  if not found then raise exception 'School not found'; end if;
  if sc.active then raise exception 'Turn the school off first, then delete it.'; end if;
  if trim(coalesce(p_confirm_name, '')) <> trim(sc.name) then raise exception 'The name doesn''t match. Type it exactly as shown.'; end if;
  delete from auth.users where id in (
    select mp.user_id from va_staff_programs mp where mp.school_id = sc.id
       and mp.user_id not in (select user_id from va_owners)
       and not exists (select 1 from va_staff_programs o where o.user_id = mp.user_id and o.school_id <> sc.id));
  for r in select mp.user_id from va_staff_programs mp where mp.school_id = sc.id loop
    delete from va_staff_programs where user_id = r.user_id and school_id = sc.id;
    perform public.va__staff_sync(r.user_id);
  end loop;
  update va_owners set viewing_school = null where viewing_school = sc.id;
  delete from va_schools where id = sc.id;
  delete from va_accounts a where not exists (select 1 from va_schools s where s.account_id = a.id);
end $$;

revoke execute on function public.va_my_programs() from public, anon;
grant execute on function public.va_my_programs() to authenticated;
revoke execute on function public.va_switch_program(uuid) from public, anon;
grant execute on function public.va_switch_program(uuid) to authenticated;
revoke execute on function public.va_staff_set_programs(uuid, uuid[], text[]) from public, anon;
grant execute on function public.va_staff_set_programs(uuid, uuid[], text[]) to authenticated;
revoke execute on function public.va_owner_rename_account(uuid, text) from public, anon;
grant execute on function public.va_owner_rename_account(uuid, text) to authenticated;
revoke execute on function public.va_owner_join_account(uuid, uuid) from public, anon;
grant execute on function public.va_owner_join_account(uuid, uuid) to authenticated;

create or replace function public.va_link_account() returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r record; em text; v uuid; nid uuid;
begin
  if uid is null then return json_build_object('role', null); end if;
  -- A login in more than one program: make sure it's pointed at a program it can still use
  perform public.va__staff_sync(uid);
  if exists (select 1 from va_owners where user_id = uid) then
    v := public.va__owner_viewing();
    return json_build_object('role', 'owner', 'name', (select name from va_owners where user_id = uid), 'username', (select username from va_owners where user_id = uid), 'viewing', v,
      'viewing_name', (select name from va_schools where id = v),
      'perms', case when v is null then '{}'::text[] else array['dashboard','students_view','flags_view'] end);
  end if;
  select s.*, c.active as school_on into r from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if not r.active then return json_build_object('role', null, 'inactive', true); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true, 'is_director', r.role = 'director'); end if;
    update va_staff set last_sign_in = now() where user_id = uid;
    return json_build_object('role', r.role, 'school_id', r.school_id, 'name', r.name, 'username', r.username,
      'must_change', r.must_change, 'perms', public.va_perms_of(uid));
  end if;
  -- A student's login can move to a new school: if their linked record is closed (or a newer school
  -- has added them with the same email), the login moves to the newest open record.
  select lower(email) into em from auth.users where id = uid and email_confirmed_at is not null;
  select s.id, s.school_id, s.username, s.created_at, s.status, s.status_date, c.active as school_on into r
    from va_students s join va_schools c on c.id = s.school_id where s.user_id = uid order by s.created_at desc limit 1;
  if em is not null then
    select s.id into nid from va_students s join va_schools c on c.id = s.school_id
     where s.user_id is null and lower(s.email) = em and c.active and not public.va__student_closed(s.status, s.status_date)
       and (r.id is null
            or ((public.va__student_closed(r.status, r.status_date) or not r.school_on or s.created_at > r.created_at) and s.school_id <> r.school_id))
     order by s.created_at desc limit 1;
    if nid is not null then
      if r.id is not null then
        update va_students set user_id = null, username = null, account_moved_at = now() where user_id = uid;
        update va_students set user_id = uid, username = r.username, welcome_pending = true, account_moved_at = null where id = nid;
      else
        update va_students set user_id = uid, account_moved_at = null where id = nid;
      end if;
    end if;
  end if;
  select s.id, s.school_id, s.username, s.locked_at, s.must_change, s.status, s.status_date, c.active as school_on into r
    from va_students s join va_schools c on c.id = s.school_id where s.user_id = uid order by s.created_at desc limit 1;
  if found then
    if not r.school_on then return json_build_object('role', null, 'school_off', true); end if;
    if public.va__student_closed(r.status, r.status_date) then return json_build_object('role', null, 'closed', true, 'graduated', r.status = 'graduated'); end if;
    if r.locked_at is not null then return json_build_object('role', null, 'locked', true); end if;
    return json_build_object('role', 'student', 'school_id', r.school_id, 'username', r.username, 'must_change', r.must_change);
  end if;
  return json_build_object('role', null);
end $$;


-- Employees clock in and out from My hours on their own phone (marked "phone" on the hours report)
alter table public.va_emp_punches drop constraint if exists va_emp_punches_source_check;
alter table public.va_emp_punches add constraint va_emp_punches_source_check check (source in ('kiosk','offline','manual','phone'));

-- The employee record behind my login that can clock from My hours (the program I'm on first)
create or replace function public.va__my_clock_emp() returns va_employees
language sql stable security definer set search_path = public as $$
  select e.* from va_employees e join va_schools s on s.id = e.school_id
   where e.user_id = auth.uid() and e.active and e.self_view and s.active and coalesce((s.notice_settings->'emp'->>'on')::boolean, false)
   order by (e.school_id = public.va_my_school()) desc
   limit 1;
$$;
revoke execute on function public.va__my_clock_emp() from public, anon, authenticated;

-- Am I clocked in, and what's my schedule around today?
create or replace function public.va_my_clock() returns json
language plpgsql stable security definer set search_path = public as $$
declare e va_employees := public.va__my_clock_emp(); sc record; d date; op record;
begin
  if e.id is null then return null; end if;
  select * into sc from va_schools where id = e.school_id;
  d := (now() at time zone sc.timezone)::date;
  select * into op from va_emp_punches where employee_id = e.id and out_at is null and in_at > now() - interval '20 hours' order by in_at desc limit 1;
  return json_build_object('employee', json_build_object('id', e.id, 'name', e.name, 'employee_code', e.employee_code),
    'timezone', sc.timezone, 'in_at', op.in_at, 'source', op.source,
    'schedule', public.va__emp_sched(e.school_id, e.id, d - 1, d + 1));
end $$;

-- Clock in or out from my phone
create or replace function public.va_my_punch() returns json
language plpgsql security definer set search_path = public as $$
declare e va_employees := public.va__my_clock_emp();
begin
  if e.id is null then raise exception 'Your login can''t clock in from here. Ask your director to turn on “They can see their own hours” for you.'; end if;
  return public.va__emp_punch(e.school_id, e, now(), 'phone', auth.uid());
end $$;

revoke execute on function public.va_my_clock() from public, anon;
grant execute on function public.va_my_clock() to authenticated;
revoke execute on function public.va_my_punch() from public, anon;
grant execute on function public.va_my_punch() to authenticated;

-- ===== update-clinic.sql =====
-- =====================================================================
-- Clinic, phase 1 (update-clinic.sql): front desk, rotation, walk-ins, clients,
-- services and prices, "Done with client" from the student's phone, TV board.
-- =====================================================================

-- ---------- Access: two new things a login can be allowed to do ----------
-- clinic       = Front desk and Clients
-- clinic_setup = Change the rotation order and which class is on the floor without the instructor PIN
create or replace function public.va_perms_of(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when s.role = 'director' then array['dashboard','students_view','students_edit','students_inactive','time_fix','online_credit','services_log','services_fix','flags_view','flags_review','clock','settings','services_setup','staff','notices_send','reports','clinic','clinic_setup'] else s.perms end
    from va_staff s join va_schools c on c.id = s.school_id where s.user_id = uid and s.active and c.active;
$$;
create or replace function public.va__perms_raw(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when role = 'director' then array['dashboard','students_view','students_edit','students_inactive','time_fix','online_credit','services_log','services_fix','flags_view','flags_review','clock','settings','services_setup','staff','notices_send','reports','clinic','clinic_setup'] else perms end from va_staff where user_id = uid;
$$;

-- ---------- Settings ----------
-- clinic: {pay_when: 'checkin'|'checkout', card, cash, other, multi_student, history_months, check_minutes}
alter table public.va_schools add column if not exists clinic jsonb not null default '{}'::jsonb;
alter table public.va_schools add column if not exists clinic_pin_hash text;
-- When a class works the clinic floor (optional). No times = on the floor whenever it's clocked in.
alter table public.va_classes add column if not exists floor_start time;
alter table public.va_classes add column if not exists floor_end time;

create or replace function public.va__clinic(sid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('pay_when', 'checkin', 'card', true, 'cash', false, 'other', false,
                            'multi_student', false, 'history_months', 15, 'check_minutes', 45)
         || coalesce((select clinic from va_schools where id = sid), '{}'::jsonb)
         || jsonb_build_object('has_pin', (select clinic_pin_hash is not null from va_schools where id = sid));
$$;
revoke execute on function public.va__clinic(uuid) from public, anon, authenticated;

-- ---------- Service menu with prices ----------
create table if not exists public.va_clinic_services (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  name text not null,
  price numeric(10,2) not null default 0,
  service_type_id uuid references public.va_service_types(id) on delete set null,  -- which required service it counts toward
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists va_clinic_services_school on public.va_clinic_services (school_id, sort);

-- ---------- Clients ----------
create table if not exists public.va_clients (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  first_name text not null,
  last_name text not null default '',
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists va_clients_school on public.va_clients (school_id, last_name, first_name);

-- ---------- Tickets: one per visit ----------
create table if not exists public.va_tickets (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.va_schools(id) on delete cascade,
  client_id uuid references public.va_clients(id) on delete set null,
  client_name text not null,
  kind text not null default 'walkin' check (kind in ('walkin','appointment')),
  status text not null default 'waiting' check (status in ('waiting','with','checkout','done','cancelled')),
  requested_student_id uuid references public.va_students(id) on delete set null,
  student_id uuid references public.va_students(id) on delete set null,
  paid_method text check (paid_method in ('card','cash','other')),
  paid_at timestamptz,
  total numeric(10,2) not null default 0,
  created_by_name text,
  created_at timestamptz not null default now(),
  assigned_at timestamptz,
  done_at timestamptz,
  done_by text,
  cancel_reason text
);
create index if not exists va_tickets_open on public.va_tickets (school_id, status, created_at);
create index if not exists va_tickets_student on public.va_tickets (student_id, status);
create index if not exists va_tickets_client on public.va_tickets (client_id, created_at);

create table if not exists public.va_ticket_items (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.va_tickets(id) on delete cascade,
  school_id uuid not null references public.va_schools(id) on delete cascade,
  clinic_service_id uuid references public.va_clinic_services(id) on delete set null,
  name text not null,
  price numeric(10,2) not null default 0,
  service_type_id uuid references public.va_service_types(id) on delete set null,
  student_id uuid references public.va_students(id) on delete set null    -- set only when a second student does this part
);
create index if not exists va_ticket_items_ticket on public.va_ticket_items (ticket_id);

-- ---------- Rotation: each class keeps its own order, carried over day to day ----------
create table if not exists public.va_rotation (
  school_id uuid not null references public.va_schools(id) on delete cascade,
  class_id uuid not null references public.va_classes(id) on delete cascade,
  student_id uuid not null references public.va_students(id) on delete cascade,
  pos double precision not null,
  off_floor boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (class_id, student_id)
);
-- Which class the desk put on the floor today (overrides the floor times for the rest of the day)
create table if not exists public.va_floor (
  school_id uuid not null references public.va_schools(id) on delete cascade,
  day date not null,
  class_id uuid references public.va_classes(id) on delete cascade,
  set_by_name text,
  set_at timestamptz not null default now(),
  primary key (school_id, day)
);

-- ---------- Who can read what (writes go through the functions below) ----------
alter table public.va_clinic_services enable row level security;
alter table public.va_clients enable row level security;
alter table public.va_tickets enable row level security;
alter table public.va_ticket_items enable row level security;
alter table public.va_rotation enable row level security;
alter table public.va_floor enable row level security;
drop policy if exists clinic_services_read on public.va_clinic_services;
create policy clinic_services_read on public.va_clinic_services for select to authenticated
  using (school_id = public.va_my_school() and (public.va_can('clinic') or public.va_can('settings')));
drop policy if exists clients_read on public.va_clients;
create policy clients_read on public.va_clients for select to authenticated using (school_id = public.va_my_school() and public.va_can('clinic'));
drop policy if exists tickets_read on public.va_tickets;
create policy tickets_read on public.va_tickets for select to authenticated
  using ((school_id = public.va_my_school() and public.va_can('clinic'))
         or student_id in (select id from public.va_students where user_id = auth.uid()));
drop policy if exists ticket_items_read on public.va_ticket_items;
create policy ticket_items_read on public.va_ticket_items for select to authenticated using (school_id = public.va_my_school() and public.va_can('clinic'));
drop policy if exists rotation_read on public.va_rotation;
create policy rotation_read on public.va_rotation for select to authenticated using (school_id = public.va_my_school() and public.va_can('clinic'));
drop policy if exists floor_read on public.va_floor;
create policy floor_read on public.va_floor for select to authenticated using (school_id = public.va_my_school() and public.va_can('clinic'));

grant select on public.va_clinic_services, public.va_clients, public.va_tickets, public.va_ticket_items, public.va_rotation, public.va_floor to authenticated;

do $$
declare t text;
begin
  foreach t in array array['va_tickets','va_rotation','va_floor'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- Helpers ----------
create or replace function public.va__clinic_need() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.va_can('clinic') then raise exception 'Your login doesn''t include the front desk'; end if;
  return public.va_my_school();
end $$;
revoke execute on function public.va__clinic_need() from public, anon, authenticated;

-- Rotation order and the floor switch need Clinic setup access or the instructor PIN
create or replace function public.va__clinic_unlocked(sid uuid, p_pin text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.va_can('clinic_setup')
      or (coalesce(p_pin, '') <> '' and exists (select 1 from va_schools where id = sid and clinic_pin_hash is not null
                                                and clinic_pin_hash = extensions.crypt(p_pin, clinic_pin_hash)));
$$;
revoke execute on function public.va__clinic_unlocked(uuid, text) from public, anon, authenticated;

create or replace function public.va__local_now(sid uuid) returns timestamp
language sql stable security definer set search_path = public as $$
  select now() at time zone coalesce((select timezone from va_schools where id = sid), 'America/New_York');
$$;
revoke execute on function public.va__local_now(uuid) from public, anon, authenticated;

-- Students clocked in right now
create or replace function public.va__clocked_in(sid uuid) returns table (student_id uuid, class_id uuid, in_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct on (p.student_id) p.student_id, s.class_id, p.in_at
    from va_punches p join va_students s on s.id = p.student_id
   where p.school_id = sid and p.out_at is null and p.in_at > now() - interval '20 hours' and s.active
   order by p.student_id, p.in_at desc;
$$;
revoke execute on function public.va__clocked_in(uuid) from public, anon, authenticated;

-- Which class is on the floor: the desk's choice for today, else the class in its floor time,
-- else a clocked-in class with no floor times (the one whose class time it is first), else the biggest clocked-in class.
create or replace function public.va__floor_class(sid uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare lt timestamp := public.va__local_now(sid); d date := lt::date; t time := lt::time; dw int := extract(dow from lt)::int; c uuid;
begin
  select f.class_id into c from va_floor f where f.school_id = sid and f.day = d and f.class_id is not null;
  if c is not null then return c; end if;
  select k.id into c from va_classes k
    join (select ci.class_id, count(*) n from public.va__clocked_in(sid) ci group by ci.class_id) x on x.class_id = k.id
   where k.school_id = sid and k.floor_start is not null and k.floor_end is not null and dw = any(k.days) and t >= k.floor_start and t < k.floor_end
   order by x.n desc limit 1;
  if c is not null then return c; end if;
  select k.id into c from va_classes k
    join (select ci.class_id, count(*) n from public.va__clocked_in(sid) ci group by ci.class_id) x on x.class_id = k.id
   where k.school_id = sid and k.floor_start is null
   order by (dw = any(k.days) and t >= k.start_time and t < k.end_time) desc, x.n desc limit 1;
  if c is not null then return c; end if;
  select k.id into c from va_classes k
    join (select ci.class_id, count(*) n from public.va__clocked_in(sid) ci group by ci.class_id) x on x.class_id = k.id
   where k.school_id = sid order by x.n desc limit 1;
  return c;
end $$;
revoke execute on function public.va__floor_class(uuid) from public, anon, authenticated;

create or replace function public.va__ticket_json(t va_tickets) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', t.id, 'client_id', t.client_id, 'client_name', t.client_name, 'kind', t.kind, 'status', t.status,
    'requested_student_id', t.requested_student_id, 'student_id', t.student_id, 'paid_method', t.paid_method, 'total', t.total,
    'created_at', t.created_at, 'assigned_at', t.assigned_at, 'done_at', t.done_at, 'done_by', t.done_by,
    'client_notes', (select notes from va_clients where id = t.client_id),
    'items', coalesce((select json_agg(json_build_object('id', i.id, 'name', i.name, 'price', i.price, 'clinic_service_id', i.clinic_service_id,
                         'service_type_id', i.service_type_id, 'student_id', i.student_id) order by i.name) from va_ticket_items i where i.ticket_id = t.id), '[]'::json));
$$;
revoke execute on function public.va__ticket_json(va_tickets) from public, anon, authenticated;

-- Log a finished ticket's services toward the students' required services
create or replace function public.va__ticket_log(p_ticket uuid, p_by text) returns void
language plpgsql security definer set search_path = public as $$
declare t va_tickets; b uuid := gen_random_uuid();
begin
  select * into t from va_tickets where id = p_ticket;
  insert into va_service_logs (school_id, student_id, service_type_id, qty, batch_id, logged_by, logged_by_name)
  select t.school_id, coalesce(i.student_id, t.student_id), i.service_type_id, count(*)::int, b, auth.uid(), p_by
    from va_ticket_items i
   where i.ticket_id = t.id and i.service_type_id is not null and coalesce(i.student_id, t.student_id) is not null
   group by coalesce(i.student_id, t.student_id), i.service_type_id;
end $$;
revoke execute on function public.va__ticket_log(uuid, text) from public, anon, authenticated;

-- Send a student to the back of their class's line
create or replace function public.va__rotation_back(sid uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid := (select class_id from va_students where id = p_student);
begin
  if c is null then return; end if;
  insert into va_rotation (school_id, class_id, student_id, pos)
  values (sid, c, p_student, coalesce((select max(pos) from va_rotation where class_id = c), 0) + 1)
  on conflict (class_id, student_id) do update set pos = excluded.pos, updated_at = now();
end $$;
revoke execute on function public.va__rotation_back(uuid, uuid) from public, anon, authenticated;

-- Services picked for a ticket (only this school's active menu items)
create or replace function public.va__ticket_items_set(p_ticket uuid, p_services uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare t va_tickets;
begin
  select * into t from va_tickets where id = p_ticket;
  if coalesce(array_length(p_services, 1), 0) = 0 then raise exception 'Pick at least one service'; end if;
  if exists (select 1 from unnest(p_services) u(x) where not exists (select 1 from va_clinic_services c where c.id = u.x and c.school_id = t.school_id)) then
    raise exception 'That service isn''t on your menu';
  end if;
  delete from va_ticket_items where ticket_id = t.id;
  insert into va_ticket_items (ticket_id, school_id, clinic_service_id, name, price, service_type_id)
  select t.id, t.school_id, c.id, c.name, c.price, c.service_type_id from unnest(p_services) u(x) join va_clinic_services c on c.id = u.x;
  update va_tickets set total = (select coalesce(sum(price), 0) from va_ticket_items where ticket_id = t.id) where id = t.id;
end $$;
revoke execute on function public.va__ticket_items_set(uuid, uuid[]) from public, anon, authenticated;

-- ---------- The front desk board ----------
create or replace function public.va_clinic_board() returns json
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); st jsonb := public.va__clinic(sid); fc uuid; d date := public.va__local_now(sid)::date;
begin
  -- Visit history older than the school's setting is removed (services logged for students stay)
  delete from va_tickets where school_id = sid and status in ('done','cancelled')
     and created_at < now() - make_interval(months => greatest(3, coalesce((st->>'history_months')::int, 15)));
  fc := public.va__floor_class(sid);
  return json_build_object(
    'settings', st - 'has_pin' || jsonb_build_object('has_pin', st->'has_pin'),
    'today', d,
    'floor', json_build_object('class_id', fc, 'name', (select name from va_classes where id = fc),
                               'manual', exists (select 1 from va_floor where school_id = sid and day = d and class_id is not null)),
    'classes', coalesce((select json_agg(json_build_object('id', k.id, 'name', k.name, 'floor_start', to_char(k.floor_start, 'HH24:MI'), 'floor_end', to_char(k.floor_end, 'HH24:MI'),
                    'clocked_in', (select count(*) from public.va__clocked_in(sid) ci where ci.class_id = k.id)) order by k.name) from va_classes k where k.school_id = sid), '[]'::json),
    'present', coalesce((select json_agg(json_build_object('student_id', ci.student_id, 'class_id', ci.class_id, 'in_at', ci.in_at,
                    'name', s.first_name || ' ' || s.last_name, 'pos', r.pos, 'off_floor', coalesce(r.off_floor, false),
                    'busy', exists (select 1 from va_tickets x where x.student_id = ci.student_id and x.status = 'with'),
                    'requests', (select count(*) from va_tickets x where x.requested_student_id = ci.student_id and x.status = 'waiting'))
                    order by r.pos nulls last, s.last_name)
                  from public.va__clocked_in(sid) ci join va_students s on s.id = ci.student_id
                  left join va_rotation r on r.class_id = ci.class_id and r.student_id = ci.student_id), '[]'::json),
    'tickets', coalesce((select json_agg(public.va__ticket_json(t) order by t.created_at) from va_tickets t
                  where t.school_id = sid and (t.status in ('waiting','with','checkout')
                     or (t.status in ('done','cancelled') and (t.created_at at time zone coalesce((select timezone from va_schools where id = sid), 'America/New_York'))::date = d))), '[]'::json),
    'menu', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'price', c.price, 'service_type_id', c.service_type_id) order by c.sort, c.name)
                  from va_clinic_services c where c.school_id = sid and c.active), '[]'::json));
end $$;

-- Put clocked-in students who aren't in their class's line yet into it (the desk works out the spot by hours)
create or replace function public.va_rotation_place(p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); r jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into va_rotation (school_id, class_id, student_id, pos)
    select sid, s.class_id, s.id, (r->>'pos')::double precision from va_students s
     where s.id = (r->>'student_id')::uuid and s.school_id = sid and s.class_id is not null
    on conflict (class_id, student_id) do nothing;
  end loop;
end $$;

-- Reorder: move a student to a new spot (instructor PIN unless the login has Clinic setup)
create or replace function public.va_rotation_move(p_student uuid, p_pos double precision, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need();
begin
  if not public.va__clinic_unlocked(sid, p_pin) then raise exception 'Enter the instructor PIN to change the order'; end if;
  update va_rotation set pos = p_pos, updated_at = now() where school_id = sid and student_id = p_student
     and class_id = (select class_id from va_students where id = p_student);
  if not found then raise exception 'That student isn''t in the rotation'; end if;
end $$;

create or replace function public.va_rotation_off(p_student uuid, p_off boolean) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need();
begin
  update va_rotation set off_floor = coalesce(p_off, false), updated_at = now() where school_id = sid and student_id = p_student
     and class_id = (select class_id from va_students where id = p_student);
  if not found then raise exception 'That student isn''t in the rotation'; end if;
end $$;

-- Which class is on the floor for the rest of today (null = go back to automatic)
create or replace function public.va_floor_set(p_class uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); d date := public.va__local_now(sid)::date;
begin
  if not public.va__clinic_unlocked(sid, p_pin) then raise exception 'Enter the instructor PIN to switch the class on the floor'; end if;
  if p_class is not null and not exists (select 1 from va_classes where id = p_class and school_id = sid) then raise exception 'Class not found'; end if;
  insert into va_floor (school_id, day, class_id, set_by_name) values (sid, d, p_class, public.va__my_name())
  on conflict (school_id, day) do update set class_id = excluded.class_id, set_by_name = excluded.set_by_name, set_at = now();
end $$;

-- Check the instructor PIN (the desk unlocks reordering for a few seconds)
create or replace function public.va_clinic_pin_check(p_pin text) returns boolean
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need();
begin
  perform pg_sleep(0.3);
  return public.va__clinic_unlocked(sid, p_pin);
end $$;

-- ---------- Clients ----------
create or replace function public.va_clients_search(p_q text) returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); q text := lower(trim(coalesce(p_q, ''))); digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  return coalesce((select json_agg(x) from (
    select c.id, c.first_name, c.last_name, c.phone, c.email, c.notes,
      (select count(*) from va_tickets t where t.client_id = c.id and t.status = 'done') as visits,
      (select max(t.created_at) from va_tickets t where t.client_id = c.id and t.status = 'done') as last_visit
      from va_clients c
     where c.school_id = sid and (q = '' or lower(c.first_name || ' ' || c.last_name) like '%' || q || '%' or lower(c.last_name) like q || '%'
            or (length(digits) >= 3 and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') like '%' || digits || '%'))
     order by (q <> '' and lower(c.first_name || ' ' || c.last_name) like q || '%') desc, c.last_name, c.first_name
     limit case when q = '' then 200 else 25 end) x), '[]'::json);
end $$;

create or replace function public.va_client_detail(p_client uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); c va_clients;
begin
  select * into c from va_clients where id = p_client and school_id = sid;
  if not found then raise exception 'Client not found'; end if;
  return json_build_object('client', to_json(c),
    'visits', coalesce((select json_agg(json_build_object('id', t.id, 'at', t.created_at, 'total', t.total, 'paid_method', t.paid_method,
                 'student', (select first_name || ' ' || left(last_name, 1) || '.' from va_students where id = t.student_id),
                 'services', (select string_agg(i.name, ', ' order by i.name) from va_ticket_items i where i.ticket_id = t.id)) order by t.created_at desc)
               from va_tickets t where t.client_id = c.id and t.status = 'done'), '[]'::json));
end $$;

create or replace function public.va_client_save(p_client uuid, p_first text, p_last text, p_phone text, p_email text, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); id uuid;
begin
  if coalesce(trim(p_first), '') = '' then raise exception 'Enter the client''s first name'; end if;
  if p_client is null then
    insert into va_clients (school_id, first_name, last_name, phone, email, notes)
    values (sid, trim(p_first), trim(coalesce(p_last, '')), nullif(trim(coalesce(p_phone, '')), ''), nullif(trim(coalesce(p_email, '')), ''), nullif(trim(coalesce(p_notes, '')), ''))
    returning va_clients.id into id;
  else
    update va_clients set first_name = trim(p_first), last_name = trim(coalesce(p_last, '')), phone = nullif(trim(coalesce(p_phone, '')), ''),
      email = nullif(trim(coalesce(p_email, '')), ''), notes = nullif(trim(coalesce(p_notes, '')), ''), updated_at = now()
     where va_clients.id = p_client and school_id = sid returning va_clients.id into id;
    if id is null then raise exception 'Client not found'; end if;
  end if;
  return id;
end $$;

-- ---------- Tickets ----------
-- A walk-in: existing client (p_client) or a new one (p_new: {first, last, phone}), services, how they paid,
-- a requested student (optional), and a student to assign right away (optional)
create or replace function public.va_ticket_create(p_client uuid, p_new jsonb, p_services uuid[], p_method text, p_requested uuid, p_assign uuid) returns json
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); st jsonb := public.va__clinic(sid); cid uuid := p_client; nm text; t va_tickets;
begin
  if cid is null then
    cid := public.va_client_save(null, p_new->>'first', p_new->>'last', p_new->>'phone', null, null);
  elsif not exists (select 1 from va_clients where id = cid and school_id = sid) then raise exception 'Client not found';
  end if;
  select trim(first_name || ' ' || last_name) into nm from va_clients where id = cid;
  if st->>'pay_when' = 'checkin' and p_method is null then raise exception 'Pick how they paid'; end if;
  if p_method is not null and p_method not in ('card','cash','other') then raise exception 'Pick how they paid'; end if;
  if p_requested is not null and not exists (select 1 from va_students where id = p_requested and school_id = sid) then raise exception 'Student not found'; end if;
  if p_assign is not null and not exists (select 1 from va_students where id = p_assign and school_id = sid) then raise exception 'Student not found'; end if;
  insert into va_tickets (school_id, client_id, client_name, status, requested_student_id, student_id, paid_method, paid_at, created_by_name, assigned_at)
  values (sid, cid, nm, case when p_assign is null then 'waiting' else 'with' end, p_requested, p_assign, p_method,
          case when p_method is null then null else now() end, public.va__my_name(), case when p_assign is null then null else now() end)
  returning * into t;
  perform public.va__ticket_items_set(t.id, p_services);
  update va_clients set updated_at = now() where id = cid;
  select * into t from va_tickets where id = t.id;
  return public.va__ticket_json(t);
end $$;

create or replace function public.va_ticket_assign(p_ticket uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); t va_tickets;
begin
  select * into t from va_tickets where id = p_ticket and school_id = sid for update;
  if not found then raise exception 'Ticket not found'; end if;
  if t.status not in ('waiting','with') then raise exception 'This client is already done'; end if;
  if p_student is null then
    update va_tickets set status = 'waiting', student_id = null, assigned_at = null where id = t.id;
    return;
  end if;
  if not exists (select 1 from va_students where id = p_student and school_id = sid) then raise exception 'Student not found'; end if;
  update va_tickets set status = 'with', student_id = p_student, assigned_at = case when t.student_id is distinct from p_student then now() else t.assigned_at end where id = t.id;
end $$;

create or replace function public.va_ticket_services(p_ticket uuid, p_services uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need();
begin
  if not exists (select 1 from va_tickets where id = p_ticket and school_id = sid and status in ('waiting','with','checkout')) then raise exception 'Ticket not found'; end if;
  perform public.va__ticket_items_set(p_ticket, p_services);
end $$;

-- Second student on one part of a ticket (when the school allows it)
create or replace function public.va_ticket_item_student(p_item uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need();
begin
  if not coalesce((public.va__clinic(sid)->>'multi_student')::boolean, false) then raise exception 'More than one student per ticket is turned off in Clinic settings'; end if;
  if p_student is not null and not exists (select 1 from va_students where id = p_student and school_id = sid) then raise exception 'Student not found'; end if;
  update va_ticket_items set student_id = p_student where id = p_item and school_id = sid
     and ticket_id in (select id from va_tickets where status in ('waiting','with','checkout'));
  if not found then raise exception 'Ticket not found'; end if;
end $$;

-- Finished with the client: from the desk, or the student's own phone
create or replace function public.va__ticket_finish(t va_tickets, p_by text, p_by_label text) returns void
language plpgsql security definer set search_path = public as $$
declare st jsonb := public.va__clinic(t.school_id);
begin
  if t.status <> 'with' then raise exception 'This client isn''t with a student right now'; end if;
  if st->>'pay_when' = 'checkout' and t.paid_at is null then
    update va_tickets set status = 'checkout', done_at = now(), done_by = p_by where id = t.id;
  else
    update va_tickets set status = 'done', done_at = now(), done_by = p_by where id = t.id;
    perform public.va__ticket_log(t.id, p_by_label);
  end if;
  -- A requested student keeps their spot; otherwise back of the line
  if t.requested_student_id is distinct from t.student_id then perform public.va__rotation_back(t.school_id, t.student_id); end if;
end $$;
revoke execute on function public.va__ticket_finish(va_tickets, text, text) from public, anon, authenticated;

create or replace function public.va_ticket_done(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); t va_tickets;
begin
  select * into t from va_tickets where id = p_ticket and school_id = sid for update;
  if not found then raise exception 'Ticket not found'; end if;
  perform public.va__ticket_finish(t, 'desk', 'Front desk (clinic)');
end $$;

-- Paid at the end (schools set to "At check-out")
create or replace function public.va_ticket_checkout(p_ticket uuid, p_services uuid[], p_method text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); t va_tickets;
begin
  select * into t from va_tickets where id = p_ticket and school_id = sid for update;
  if not found then raise exception 'Ticket not found'; end if;
  if t.status not in ('checkout','with') then raise exception 'This client isn''t ready to check out'; end if;
  if p_method not in ('card','cash','other') then raise exception 'Pick how they paid'; end if;
  if p_services is not null then perform public.va__ticket_items_set(t.id, p_services); end if;
  if t.status = 'with' then
    if t.requested_student_id is distinct from t.student_id then perform public.va__rotation_back(sid, t.student_id); end if;
  end if;
  update va_tickets set status = 'done', paid_method = p_method, paid_at = now(), done_at = coalesce(done_at, now()), done_by = coalesce(done_by, 'desk') where id = t.id;
  perform public.va__ticket_log(t.id, 'Front desk (clinic)');
end $$;

create or replace function public.va_ticket_cancel(p_ticket uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need();
begin
  update va_tickets set status = 'cancelled', cancel_reason = nullif(trim(coalesce(p_reason, '')), ''), done_at = now()
   where id = p_ticket and school_id = sid and status in ('waiting','with','checkout');
  if not found then raise exception 'Ticket not found'; end if;
end $$;

-- ---------- The student's phone ----------
create or replace function public.va_my_ticket() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', t.id, 'client_name', t.client_name, 'assigned_at', t.assigned_at,
    'requested', t.requested_student_id = t.student_id,
    'services', (select coalesce(json_agg(i.name order by i.name), '[]'::json) from va_ticket_items i where i.ticket_id = t.id),
    'notes', c.notes,
    'visits', (select count(*) from va_tickets x where x.client_id = t.client_id and x.status = 'done'))
    from va_tickets t left join va_clients c on c.id = t.client_id
   where t.status = 'with' and t.student_id in (select id from va_students where user_id = auth.uid())
   order by t.assigned_at desc nulls last limit 1;
$$;

create or replace function public.va_my_ticket_done(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t va_tickets; nm text;
begin
  select * into t from va_tickets where id = p_ticket and student_id in (select id from va_students where user_id = auth.uid()) for update;
  if not found then raise exception 'This client isn''t assigned to you'; end if;
  select first_name || ' ' || last_name into nm from va_students where id = t.student_id;
  perform public.va__ticket_finish(t, 'student', nm || ' (Done with client)');
end $$;

-- ---------- TV board (read only, first names) ----------
create or replace function public.va_clinic_tv() returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); fc uuid := public.va__floor_class(sid);
begin
  return json_build_object('school', (select name from va_schools where id = sid), 'floor', (select name from va_classes where id = fc),
    'line', coalesce((select json_agg(json_build_object('name', s.first_name || ' ' || left(s.last_name, 1) || '.',
              'busy', exists (select 1 from va_tickets x where x.student_id = s.id and x.status = 'with'),
              'requests', (select count(*) from va_tickets x where x.requested_student_id = s.id and x.status = 'waiting')) order by r.pos)
             from public.va__clocked_in(sid) ci join va_students s on s.id = ci.student_id
             join va_rotation r on r.class_id = ci.class_id and r.student_id = ci.student_id
            where ci.class_id = fc and not r.off_floor), '[]'::json),
    'waiting', (select count(*) from va_tickets where school_id = sid and status = 'waiting'),
    'with', coalesce((select json_agg(json_build_object('student', s.first_name || ' ' || left(s.last_name, 1) || '.',
              'client', split_part(t.client_name, ' ', 1), 'since', t.assigned_at) order by t.assigned_at)
             from va_tickets t join va_students s on s.id = t.student_id where t.school_id = sid and t.status = 'with'), '[]'::json));
end $$;

-- ---------- Settings and the service menu (director) ----------
create or replace function public.va_clinic_settings_save(p_settings jsonb, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va_my_school(); s jsonb := coalesce(p_settings, '{}'::jsonb);
begin
  if not public.va_can('settings') then raise exception 'Your login doesn''t allow changing school settings'; end if;
  if coalesce(s->>'pay_when', 'checkin') not in ('checkin','checkout') then raise exception 'Pick when clients pay'; end if;
  if not (coalesce((s->>'card')::boolean, false) or coalesce((s->>'cash')::boolean, false) or coalesce((s->>'other')::boolean, false)) then
    raise exception 'Turn on at least one way to pay';
  end if;
  if coalesce((s->>'history_months')::int, 15) not in (3, 6, 15, 24) then raise exception 'Pick how long to keep visit history'; end if;
  if coalesce((s->>'check_minutes')::int, 45) not between 10 and 240 then raise exception 'The check-on time must be 10 to 240 minutes'; end if;
  update va_schools set clinic = jsonb_build_object('pay_when', coalesce(s->>'pay_when', 'checkin'),
      'card', coalesce((s->>'card')::boolean, false), 'cash', coalesce((s->>'cash')::boolean, false), 'other', coalesce((s->>'other')::boolean, false),
      'multi_student', coalesce((s->>'multi_student')::boolean, false), 'history_months', coalesce((s->>'history_months')::int, 15),
      'check_minutes', coalesce((s->>'check_minutes')::int, 45))
   where id = sid;
  if coalesce(p_pin, '') <> '' then
    if p_pin !~ '^\d{4,8}$' then raise exception 'The instructor PIN must be 4 to 8 numbers'; end if;
    update va_schools set clinic_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')) where id = sid;
  end if;
end $$;

create or replace function public.va_clinic_settings() returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.va_my_school();
begin
  if not (public.va_can('settings') or public.va_can('clinic')) then raise exception 'Not allowed'; end if;
  return json_build_object('settings', public.va__clinic(sid),
    'menu', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'price', c.price, 'service_type_id', c.service_type_id, 'active', c.active) order by c.sort, c.name)
             from va_clinic_services c where c.school_id = sid), '[]'::json));
end $$;

-- The whole service menu at once: rows with an id are updated, new rows added, rows left out removed
create or replace function public.va_clinic_services_save(p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va_my_school(); r jsonb; n int := 0; keep uuid[] := '{}'; id uuid;
begin
  if not (public.va_can('settings') or public.va_can('services_setup')) then raise exception 'Your login doesn''t allow changing the service menu'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    n := n + 1;
    if coalesce(trim(r->>'name'), '') = '' then raise exception 'Every service needs a name'; end if;
    if coalesce((r->>'price')::numeric, 0) < 0 then raise exception 'Prices can''t be negative'; end if;
    if nullif(r->>'service_type_id', '') is not null and not exists (select 1 from va_service_types where va_service_types.id = (r->>'service_type_id')::uuid and school_id = sid) then
      raise exception 'Pick a required service from your list';
    end if;
    if nullif(r->>'id', '') is not null and exists (select 1 from va_clinic_services where va_clinic_services.id = (r->>'id')::uuid and school_id = sid) then
      update va_clinic_services set name = trim(r->>'name'), price = coalesce((r->>'price')::numeric, 0),
        service_type_id = nullif(r->>'service_type_id', '')::uuid, active = coalesce((r->>'active')::boolean, true), sort = n
       where va_clinic_services.id = (r->>'id')::uuid returning va_clinic_services.id into id;
    else
      insert into va_clinic_services (school_id, name, price, service_type_id, active, sort)
      values (sid, trim(r->>'name'), coalesce((r->>'price')::numeric, 0), nullif(r->>'service_type_id', '')::uuid, coalesce((r->>'active')::boolean, true), n)
      returning va_clinic_services.id into id;
    end if;
    keep := keep || id;
  end loop;
  delete from va_clinic_services where school_id = sid and not (va_clinic_services.id = any(keep));
end $$;

do $$
declare f text;
begin
  foreach f in array array['va_clinic_board()','va_rotation_place(jsonb)','va_rotation_move(uuid, double precision, text)','va_rotation_off(uuid, boolean)',
    'va_floor_set(uuid, text)','va_clinic_pin_check(text)','va_clients_search(text)','va_client_detail(uuid)','va_client_save(uuid, text, text, text, text, text)',
    'va_ticket_create(uuid, jsonb, uuid[], text, uuid, uuid)','va_ticket_assign(uuid, uuid)','va_ticket_services(uuid, uuid[])','va_ticket_item_student(uuid, uuid)',
    'va_ticket_done(uuid)','va_ticket_checkout(uuid, uuid[], text)','va_ticket_cancel(uuid, text)','va_my_ticket()','va_my_ticket_done(uuid)','va_clinic_tv()',
    'va_clinic_settings_save(jsonb, text)','va_clinic_settings()','va_clinic_services_save(jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== update-haircut-note.sql =====
-- Vono Academy: haircut note on each client, replaced each visit by the student who did the cut.
-- Run after update-clinic.sql. Safe to run more than once.

alter table public.va_clients add column if not exists hair_note text;
alter table public.va_clients add column if not exists hair_note_by uuid references public.va_students(id) on delete set null;
alter table public.va_clients add column if not exists hair_note_by_name text;
alter table public.va_clients add column if not exists hair_note_at timestamptz;

-- Search results now carry the last haircut note (the walk-in pop-up shows it)
create or replace function public.va_clients_search(p_q text) returns json
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need(); q text := lower(trim(coalesce(p_q, ''))); digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  return coalesce((select json_agg(x) from (
    select c.id, c.first_name, c.last_name, c.phone, c.email, c.notes, c.hair_note, c.hair_note_by_name, c.hair_note_at,
      (select count(*) from va_tickets t where t.client_id = c.id and t.status = 'done') as visits,
      (select max(t.created_at) from va_tickets t where t.client_id = c.id and t.status = 'done') as last_visit
      from va_clients c
     where c.school_id = sid and (q = '' or lower(c.first_name || ' ' || c.last_name) like '%' || q || '%' or lower(c.last_name) like q || '%'
            or (length(digits) >= 3 and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') like '%' || digits || '%'))
     order by (q <> '' and lower(c.first_name || ' ' || c.last_name) like q || '%') desc, c.last_name, c.first_name
     limit case when q = '' then 200 else 25 end) x), '[]'::json);
end $$;

-- The student's card shows the last haircut note
create or replace function public.va_my_ticket() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', t.id, 'client_name', t.client_name, 'assigned_at', t.assigned_at,
    'requested', t.requested_student_id = t.student_id,
    'services', (select coalesce(json_agg(i.name order by i.name), '[]'::json) from va_ticket_items i where i.ticket_id = t.id),
    'notes', c.notes, 'has_client', c.id is not null,
    'hair_note', c.hair_note, 'hair_note_by', c.hair_note_by_name, 'hair_note_at', c.hair_note_at,
    'visits', (select count(*) from va_tickets x where x.client_id = t.client_id and x.status = 'done'))
    from va_tickets t left join va_clients c on c.id = t.client_id
   where t.status = 'with' and t.student_id in (select id from va_students where user_id = auth.uid())
   order by t.assigned_at desc nulls last limit 1;
$$;

-- Done with client, with an optional new haircut note. A blank or unchanged note keeps the old one.
drop function if exists public.va_my_ticket_done(uuid);
create or replace function public.va_my_ticket_done(p_ticket uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t va_tickets; nm text; short text; n text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into t from va_tickets where id = p_ticket and student_id in (select id from va_students where user_id = auth.uid()) for update;
  if not found then raise exception 'This client isn''t assigned to you'; end if;
  if length(n) > 500 then raise exception 'Keep the haircut note under 500 characters'; end if;
  select first_name || ' ' || last_name, first_name || ' ' || left(last_name, 1) || '.' into nm, short from va_students where id = t.student_id;
  if n is not null and t.client_id is not null then
    update va_clients set hair_note = n, hair_note_by = t.student_id, hair_note_by_name = short, hair_note_at = now()
     where id = t.client_id and hair_note is distinct from n;
  end if;
  perform public.va__ticket_finish(t, 'student', nm || ' (Done with client)');
end $$;

-- A director (or anyone with clinic setup) can clear a wrong note
create or replace function public.va_client_hair_note_clear(p_client uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.va__clinic_need();
begin
  if not public.va_can('clinic_setup') then raise exception 'Only a director can clear the haircut note'; end if;
  update va_clients set hair_note = null, hair_note_by = null, hair_note_by_name = null, hair_note_at = null
   where id = p_client and school_id = sid;
  if not found then raise exception 'Client not found'; end if;
end $$;

revoke execute on function public.va_my_ticket_done(uuid, text) from public, anon;
grant execute on function public.va_my_ticket_done(uuid, text) to authenticated;
revoke execute on function public.va_client_hair_note_clear(uuid) from public, anon;
grant execute on function public.va_client_hair_note_clear(uuid) to authenticated;
