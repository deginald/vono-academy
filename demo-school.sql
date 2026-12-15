-- =====================================================================
-- Vono Academy: fill the DEMO school with sample students
--
-- Before running: in the Owner dashboard, add a school named exactly
--   Vono Demo Academy
-- (short name: demo, admin username: admin-demo).
--
-- This only touches the school named "Vono Demo Academy". It stops if
-- that school already has students, so it can't change a real school.
-- To start over, run remove-demo-data.sql, then this file again.
-- No emails are sent: the sample students have no email addresses.
-- =====================================================================
do $$
declare
  sc record; dy uuid; ev uuid; yest date; st record; sid uuid; d date; n int; k int;
  t record; total numeric;
begin
  select * into sc from va_schools where lower(trim(name)) = 'vono demo academy';
  if sc.id is null then
    raise exception 'First add a school named "Vono Demo Academy" in the Owner dashboard.';
  end if;
  if exists (select 1 from va_students where school_id = sc.id) then
    raise exception 'Vono Demo Academy already has students. Run remove-demo-data.sql first to start over.';
  end if;

  -- last day with time: today if both classes have ended, otherwise yesterday
  yest := (now() at time zone sc.timezone)::date;
  if (now() at time zone sc.timezone)::time < time '22:00' then yest := yest - 1; end if;

  -- School settings
  update va_schools set
    required_hours = 1528, absence_limit_hours = 28,
    semester_name = 'Fall 2026', semester_start = '2026-08-17', semester_end = '2026-12-18',
    closed_dates = '{2026-09-07,2026-11-11,2026-11-26,2026-11-27}',
    street = coalesce(street, '100 Demo Street'), city = coalesce(city, 'Wilmington'),
    state = coalesce(state, 'NC'), zip = coalesce(zip, '28401'),
    levels = '{Barber I,Barber II,Barber III,Barber IV}',
    notice_settings = coalesce(notice_settings, '{}'::jsonb) || '{"program":"Barbering"}'::jsonb
  where id = sc.id;

  insert into va_semesters (school_id, name, start_date, end_date, ended_by_name, ended_at) values
    (sc.id, 'Spring 2026', '2026-01-12', '2026-05-08', 'Demo Director', '2026-05-08 17:00-04'),
    (sc.id, 'Summer 2026', '2026-05-26', '2026-07-31', 'Demo Director', '2026-07-31 17:00-04');

  -- Classes
  insert into va_classes (school_id, name, days, start_time, end_time, lunch_minutes, lunch_mode, auto_clockout, schedule)
  values (sc.id, 'Day Class', '{1,2,3,4,5}', '08:00', '16:30', 30, 'auto', '17:00', 'Full-Time') returning id into dy;
  insert into va_classes (school_id, name, days, start_time, end_time, lunch_minutes, lunch_mode, auto_clockout, schedule)
  values (sc.id, 'Evening Class', '{1,2,3,4}', '17:00', '22:00', 0, 'auto', '22:30', 'Part-Time') returning id into ev;

  -- Services
  insert into va_service_types (school_id, category, name, required, sort)
  select sc.id, 'Services', v.n, v.r, v.o from (values
    ('Clipper Cuts',72,1),('4 Basic Haircuts',23,2),('Haircut Razor',23,3),('Blow-dry Style',50,4),
    ('Flat Iron',50,5),('Thermal Iron',50,6),('Facial Shaving',72,7),('Shampoo / Scalp Massage',32,8),
    ('Facial Massage',16,9),('Hair Wrap',50,10),('Finger Wave',23,11),('Roller Set',23,12),
    ('Relaxer',23,13),('Bleaching / Highlights',50,14),('Color',50,15),('Permanent Wave',23,16)) v(n, r, o);

  -- Students: code, name, class, start (date tracking began in Vono), hours before that, level, absent days, late days, status
  for st in select * from (values
    ('2001','Jaylen','Carter',   'D', date '2026-08-17',  650, 'Barber III', 1, 2, 'enrolled', null::date),
    ('2002','Aaliyah','Brooks',  'D', date '2026-08-17',  320, 'Barber II',  2, 3, 'enrolled', null),
    ('2003','Marcus','Reed',     'D', date '2026-08-17',    0, 'Barber I',   3, 4, 'enrolled', null),
    ('2004','Destiny','Howard',  'D', date '2026-08-17',  300, 'Barber II',  4, 3, 'enrolled', null),
    ('2005','Tyrese','Coleman',  'E', date '2026-08-17',  210, 'Barber I',   1, 2, 'enrolled', null),
    ('2006','Imani','Price',     'E', date '2026-08-17',  380, 'Barber II',  2, 1, 'enrolled', null),
    ('2007','Andre','Mitchell',  'D', date '2026-08-17', 1250, 'Barber IV',  0, 1, 'graduated', date '2026-10-02'),
    ('2008','Brianna','Scott',   'E', date '2026-08-17',    0, 'Barber I',   0, 0, 'enrolled', null),
    ('2009','Darius','Hill',     'D', date '2026-08-17',  400, 'Barber II',  1, 2, 'leave',    date '2026-11-16'),
    ('2010','Kiara','Lewis',     'D', date '2026-08-17',    0, 'Barber I',   2, 1, 'enrolled', null)
  ) v(code, fn, ln, cls, sd, hrs, lvl, absent, late, status, sdate)
  loop
    insert into va_students (school_id, class_id, first_name, last_name, student_code, start_date, starting_hours, level, status, status_date, active)
    values (sc.id, case when st.cls = 'D' then dy else ev end, st.fn, st.ln, st.code, st.sd, st.hrs, st.lvl,
            st.status, st.sdate, st.status = 'enrolled')
    returning id into sid;

    -- Time clock punches for this semester (skips a few days as absences, a few late arrivals)
    insert into va_punches (school_id, student_id, in_at, out_at, source)
    select sc.id, sid,
      ((x.d + c.start_time) - make_interval(mins => 4 + abs(hashtext(st.code || x.d || 'i')) % 9)
        + case when x.r > x.cnt - st.absent - st.late and x.r <= x.cnt - st.absent
               then make_interval(mins => 12 + abs(hashtext(st.code || x.d || 'l')) % 20) else interval '0' end) at time zone sc.timezone,
      ((x.d + c.end_time) + make_interval(mins => abs(hashtext(st.code || x.d || 'o')) % 6)) at time zone sc.timezone,
      'kiosk'
    from (
      select dd::date as d,
             row_number() over (order by md5(st.code || dd::date)) as r,
             count(*) over () as cnt
      from generate_series(greatest(st.sd, date '2026-08-17'),
                           least(yest, coalesce(st.sdate - 1, yest)), interval '1 day') dd
      join va_classes c0 on c0.id = case when st.cls = 'D' then dy else ev end
      where extract(dow from dd)::int = any (c0.days)
        and not (dd::date = any ('{2026-09-07,2026-11-11,2026-11-26,2026-11-27}'::date[]))
    ) x
    join va_classes c on c.id = case when st.cls = 'D' then dy else ev end
    where x.r <= x.cnt - st.absent;

    -- Services, roughly in step with each student's hours
    select st.hrs + coalesce(sum(extract(epoch from (out_at - in_at)) / 3600), 0) into total
      from va_punches where student_id = sid;
    for t in select * from va_service_types where school_id = sc.id loop
      n := least(t.required, round(t.required * total / 1528.0 * (0.7 + (abs(hashtext(st.code || t.name)) % 50) / 100.0)))::int;
      if n > 0 then
        insert into va_service_logs (school_id, student_id, service_type_id, qty, batch_id, logged_by_name, logged_at)
        values (sc.id, sid, t.id, n, gen_random_uuid(), 'Demo Instructor',
                timestamptz '2026-08-20 15:00-04' + make_interval(days => abs(hashtext(st.code || t.name || 'd')) % 100));
      end if;
    end loop;

    -- Graduated / on leave
    if st.status <> 'enrolled' then
      insert into va_student_pauses (school_id, student_id, kind, start_date, note, created_by_name)
      values (sc.id, sid, case when st.status = 'leave' then 'leave' else 'left' end, st.sdate,
              case when st.status = 'leave' then 'Family matter, expected back in January' else 'Completed the program' end, 'Demo Director');
      insert into va_student_log (school_id, student_id, at, by_name, what)
      values (sc.id, sid, (st.sdate + time '12:00') at time zone sc.timezone, 'Demo Director',
              case when st.status = 'leave' then 'Leave of absence' else 'Graduated' end || ' on ' || to_char(st.sdate, 'Mon FMDD, YYYY'));
      update va_students set status_note = case when st.status = 'leave' then 'Family matter, expected back in January' else 'Completed the program' end where id = sid;
    end if;
  end loop;

  -- A couple of excused absences
  insert into va_absence_excuses (school_id, student_id, day, note, counts, by_name)
  select sc.id, s.id, x.d, x.note, x.counts, 'Demo Director'
  from va_students s
  cross join lateral (
    select dd::date as d,
           case when s.student_code = '2010' then 'Doctor''s note on file' else 'Car trouble, called ahead' end as note,
           s.student_code <> '2010' as counts
    from generate_series(date '2026-08-17', yest, interval '1 day') dd
    join va_classes c on c.id = s.class_id
    where extract(dow from dd)::int = any (c.days)
      and not (dd::date = any ('{2026-09-07,2026-11-11,2026-11-26,2026-11-27}'::date[]))
      and not exists (select 1 from va_punches p where p.student_id = s.id
                      and (p.in_at at time zone sc.timezone)::date = dd::date)
    order by dd limit 1
  ) x
  where s.school_id = sc.id and s.student_code in ('2004', '2010');

  raise notice 'Vono Demo Academy is filled with 10 sample students.';
end $$;
