-- Vono Academy update: setting for how long before a student can clock out again.
-- Run once in the Clinic Rotation project's SQL Editor. Safe to run more than once.

alter table public.va_schools add column if not exists repeat_seconds int not null default 15;  -- wait before the same ID can clock in/out again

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

revoke execute on function public.va_kiosk_punch(text, timestamptz) from public, anon;
grant execute on function public.va_kiosk_punch(text, timestamptz) to authenticated;
