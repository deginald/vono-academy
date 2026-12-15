-- =====================================================================
-- Vono Academy: sample EMPLOYEES for the demo school
-- Adds 3 employees to "Vono Demo Academy" with time since November 2,
-- turns on employee hours (30 minutes lunch on days over 6 hours), and
-- puts your owner email on them so a demo "Email" comes to you.
-- Safe to run again: it clears the demo employees first.
-- Run update-employee-hours.sql before this.
-- =====================================================================
do $$
declare
  sid uuid; tz text; closed date[]; my_email text;
  e record; d date; last_day date; t_in timestamp; t_out timestamp; r int; pid uuid;
  today date;
begin
  select id, timezone, closed_dates into sid, tz, closed from va_schools where lower(trim(name)) = 'vono demo academy';
  if sid is null then raise exception 'No school named "Vono Demo Academy" was found.'; end if;
  select u.email into my_email from va_owners o join auth.users u on u.id = o.user_id where u.email is not null order by o.created_at limit 1;

  delete from va_employees where school_id = sid;   -- also clears their time and edits
  update va_schools set notice_settings = coalesce(notice_settings, '{}'::jsonb) || '{"emp":{"on":true,"lunch_min":30,"lunch_after":6}}'::jsonb where id = sid;

  insert into va_employees (school_id, name, email, employee_code) values
    (sid, 'Maria Lopez', my_email, '9001'),
    (sid, 'Kevin Wright', my_email, '9002'),
    (sid, 'Lisa Grant', my_email, '9003');

  today := (now() at time zone tz)::date;
  last_day := today - 1;
  for e in select * from va_employees where school_id = sid loop
    d := date '2026-11-02';
    while d <= last_day loop
      r := abs(hashtext(e.employee_code || d::text)) % 1000;
      if extract(dow from d) between 1 and 5 and not (d = any(coalesce(closed, '{}'))) then
        t_in := null;
        if e.employee_code = '9001' then          -- instructor, full days
          t_in := d + time '07:45' + make_interval(mins => r % 16);
          t_out := d + time '16:00' + make_interval(mins => (r / 16) % 25);
        elsif e.employee_code = '9002' then       -- part-time, Mon / Wed / Fri afternoons
          if extract(dow from d) in (1, 3, 5) then
            t_in := d + time '11:55' + make_interval(mins => r % 10);
            t_out := d + time '17:00' + make_interval(mins => (r / 10) % 15);
          end if;
        else                                      -- front desk
          t_in := d + time '08:25' + make_interval(mins => r % 12);
          t_out := d + time '16:30' + make_interval(mins => (r / 12) % 12);
        end if;
        if t_in is not null then
          insert into va_emp_punches (school_id, employee_id, in_at, out_at, source)
          values (sid, e.id, t_in at time zone tz, t_out at time zone tz, 'kiosk') returning id into pid;
        end if;
      end if;
      d := d + 1;
    end loop;
  end loop;

  -- Lisa forgot to clock out one day last week (shows "No clock-out" until fixed)
  update va_emp_punches set out_at = null
   where id = (select p.id from va_emp_punches p join va_employees x on x.id = p.employee_id
                where x.school_id = sid and x.employee_code = '9003' and (p.in_at at time zone tz)::date < today - 3 order by p.in_at desc limit 1);
  -- Maria's clock-out was fixed by the director one day, with a note
  select p.id into pid from va_emp_punches p join va_employees x on x.id = p.employee_id
   where x.school_id = sid and x.employee_code = '9001' and (p.in_at at time zone tz)::date < today - 8 order by p.in_at desc limit 1;
  if pid is not null then
    insert into va_emp_punch_edits (school_id, punch_id, old_in, old_out, new_in, new_out, note, by_name)
    select sid, id, in_at, null, in_at, out_at, 'Forgot to clock out', 'Demo Director' from va_emp_punches where id = pid;
  end if;
  -- Maria and Lisa are at work right now on a weekday
  if extract(dow from today) between 1 and 5 and (now() at time zone tz)::time > time '08:40' and (now() at time zone tz)::time < time '16:00' then
    insert into va_emp_punches (school_id, employee_id, in_at, source)
    select sid, id, (today + case when employee_code = '9001' then time '07:52' else time '08:31' end) at time zone tz, 'kiosk'
      from va_employees where school_id = sid and employee_code in ('9001', '9003');
  end if;
  raise notice 'Added 3 demo employees (IDs 9001, 9002, 9003) to Vono Demo Academy.';
end $$;
