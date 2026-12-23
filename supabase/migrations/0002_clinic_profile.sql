-- Clinic OS: clinic profile fields and logo storage
-- Run in the Supabase SQL editor, or with `supabase db push`.

-- ---------------------------------------------------------------------------
-- Clinic profile columns
-- ---------------------------------------------------------------------------

alter table public.clinics
  add column if not exists contact_number text,
  add column if not exists email text,
  add column if not exists address text,
  add column if not exists description text,
  add column if not exists logo_url text,
  add column if not exists operating_hours jsonb not null default '{}'::jsonb;

alter table public.clinics
  add constraint clinics_email_format
  check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');

-- ---------------------------------------------------------------------------
-- Logo storage bucket
-- Objects are stored under "<auth user id>/<clinic id>/logo.<ext>" so storage
-- policies can scope writes to the signed-in owner. The bucket is public for
-- reads; writes stay restricted to authenticated owners.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('clinic-logos', 'clinic-logos', true)
on conflict (id) do nothing;

create policy "clinic_logos_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'clinic-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "clinic_logos_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'clinic-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "clinic_logos_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'clinic-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
