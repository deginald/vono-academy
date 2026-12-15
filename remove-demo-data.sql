-- =====================================================================
-- Vono Academy: clear the sample data from the DEMO school
-- Only touches the school named "Vono Demo Academy". The school and its
-- admin login stay, so you can run demo-school.sql again for a fresh copy.
-- =====================================================================
do $$
declare sid uuid;
begin
  select id into sid from va_schools where lower(trim(name)) = 'vono demo academy';
  if sid is null then raise exception 'No school named "Vono Demo Academy" was found.'; end if;
  delete from va_students where school_id = sid;       -- also clears their time, services, notices and history
  delete from va_employees where school_id = sid;      -- demo employees and their time
  delete from va_service_types where school_id = sid;
  delete from va_classes where school_id = sid;
  delete from va_semesters where school_id = sid;
  update va_schools set semester_name = null, semester_start = null, semester_end = null, closed_dates = '{}' where id = sid;
  raise notice 'Sample data removed from Vono Demo Academy.';
end $$;
