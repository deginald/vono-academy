-- Vono Academy: fit any clock-hour program (barbering, cosmetology, esthetics, nails, massage...)
-- New schools start with no levels (levels are optional). Existing schools keep the levels they have.
alter table public.va_schools alter column levels set default '{}';

-- Schools already using Vono Academy are barber schools: set their program to Barbering
-- so their transcripts keep saying "Barbering". Change it any time in School settings > Notices.
update public.va_schools
   set notice_settings = coalesce(notice_settings, '{}'::jsonb) || '{"program":"Barbering"}'::jsonb
 where coalesce(notice_settings->>'program', '') = '';
