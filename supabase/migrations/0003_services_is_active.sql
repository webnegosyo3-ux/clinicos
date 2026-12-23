-- Clinic OS: service activation flag
-- Run in the Supabase SQL editor, or with `supabase db push`.

alter table public.services
  add column if not exists is_active boolean not null default true;

alter table public.services
  add constraint services_is_active_boolean
  check (is_active in (true, false));
