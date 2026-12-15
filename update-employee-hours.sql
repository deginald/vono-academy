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
