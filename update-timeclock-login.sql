-- Vono Academy update: time clock login (one shared username and password per school).
-- Run once in the Clinic Rotation project's SQL Editor. Safe to run more than once.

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
