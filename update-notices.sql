-- Vono Academy update: notices (write-ups, progress reports, check-ins, Attendance Reporting Notice,
-- dismissal letters), excused absences, program levels, notice settings.
-- Run once in the SQL Editor, after update-live.sql. Safe to run more than once.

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
