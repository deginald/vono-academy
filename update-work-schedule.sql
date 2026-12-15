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
