-- Clinic OS: customer marketing consent and duplicate prevention
-- Run in the Supabase SQL editor, or with `supabase db push`.

-- Marketing consent is explicit and recorded per channel. Both default to
-- false: no customer is contacted until they opt in.
alter table public.customers
  add column if not exists sms_consent boolean not null default false,
  add column if not exists email_consent boolean not null default false;

-- Prevent duplicate customer records within the same clinic. Email is matched
-- case-insensitively; phone is matched exactly after the app trims input.
create unique index if not exists idx_customers_clinic_email
  on public.customers (clinic_id, lower(email))
  where email is not null and email <> '';

create unique index if not exists idx_customers_clinic_phone
  on public.customers (clinic_id, phone)
  where phone is not null and phone <> '';
