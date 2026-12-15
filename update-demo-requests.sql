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
