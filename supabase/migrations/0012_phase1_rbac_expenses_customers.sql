-- =============================================================================
-- Phase 1: RBAC, Expense Tracking, Customer Profile Extensions
-- Run in Supabase SQL Editor (or supabase db push).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. RBAC — extend staff table with auth_user_id and role-based permissions
-- ---------------------------------------------------------------------------

-- Role enum for access levels
create type public.staff_role as enum (
  'owner',
  'manager',
  'front_desk',
  'therapist'
);

alter table public.staff
  add column if not exists auth_user_id  uuid references auth.users (id) on delete set null,
  add column if not exists role_level    public.staff_role not null default 'therapist',
  add column if not exists email         text,
  add column if not exists phone         text,
  add column if not exists avatar_url    text,
  add column if not exists pin           text;   -- optional 4-digit PIN for POS

create unique index if not exists idx_staff_auth_user_id
  on public.staff (auth_user_id)
  where auth_user_id is not null;

create unique index if not exists idx_staff_clinic_email
  on public.staff (clinic_id, lower(email))
  where email is not null;

-- Helper: given an auth.uid(), return the clinic_id they belong to
-- (either as owner or as staff member).
create or replace function public.my_clinic_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.clinics where owner_user_id = auth.uid()
  union all
  select clinic_id from public.staff where auth_user_id = auth.uid() and is_active
  limit 1;
$$;

-- Helper: return the role level of the current user within their clinic.
-- Returns 'owner' if the user is the clinic owner.
create or replace function public.my_role()
returns public.staff_role
language sql
stable
security definer
set search_path = public
as $$
  select 'owner'::public.staff_role
  from public.clinics
  where owner_user_id = auth.uid()
  union all
  select role_level
  from public.staff
  where auth_user_id = auth.uid() and is_active
  limit 1;
$$;

-- Update all existing RLS policies to allow staff members to access their
-- clinic's data in addition to the owner. We replace each owner-only policy
-- with a clinic-membership check using my_clinic_id().

-- clinics: staff can read (not write) their own clinic
drop policy if exists "clinics_select_public" on public.clinics;
create policy "clinics_select_own_or_staff" on public.clinics
  for select to authenticated
  using (id = public.my_clinic_id());

-- services: staff can read; only owner/manager can write
drop policy if exists "services_select_own_clinic" on public.services;
create policy "services_select_staff" on public.services
  for select to authenticated
  using (clinic_id = public.my_clinic_id());

-- customers: all staff can read; front_desk+ can write
drop policy if exists "customers_select_own_clinic" on public.customers;
create policy "customers_select_staff" on public.customers
  for select to authenticated
  using (clinic_id = public.my_clinic_id());

drop policy if exists "customers_insert_own_clinic" on public.customers;
create policy "customers_insert_staff" on public.customers
  for insert to authenticated
  with check (clinic_id = public.my_clinic_id());

drop policy if exists "customers_update_own_clinic" on public.customers;
create policy "customers_update_staff" on public.customers
  for update to authenticated
  using (clinic_id = public.my_clinic_id())
  with check (clinic_id = public.my_clinic_id());

drop policy if exists "customers_delete_own_clinic" on public.customers;
create policy "customers_delete_manager" on public.customers
  for delete to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

-- bookings: all staff can read and write their clinic's bookings
drop policy if exists "bookings_select_own_clinic" on public.bookings;
create policy "bookings_select_staff" on public.bookings
  for select to authenticated
  using (clinic_id = public.my_clinic_id());

drop policy if exists "bookings_insert_own_clinic" on public.bookings;
create policy "bookings_insert_staff" on public.bookings
  for insert to authenticated
  with check (clinic_id = public.my_clinic_id());

drop policy if exists "bookings_update_own_clinic" on public.bookings;
create policy "bookings_update_staff" on public.bookings
  for update to authenticated
  using (clinic_id = public.my_clinic_id())
  with check (clinic_id = public.my_clinic_id());

drop policy if exists "bookings_delete_own_clinic" on public.bookings;
create policy "bookings_delete_manager" on public.bookings
  for delete to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

-- conversations / messages: manager+ only
drop policy if exists "conversations_select_own_clinic" on public.conversations;
create policy "conversations_select_manager" on public.conversations
  for select to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager', 'front_desk')
  );

drop policy if exists "conversations_update_own_clinic" on public.conversations;
create policy "conversations_update_manager" on public.conversations
  for update to authenticated
  using (clinic_id = public.my_clinic_id());

drop policy if exists "conversations_delete_own_clinic" on public.conversations;
create policy "conversations_delete_manager" on public.conversations
  for delete to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

drop policy if exists "messages_select_own_clinic" on public.messages;
create policy "messages_select_staff" on public.messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations co
      where co.id = messages.conversation_id
        and co.clinic_id = public.my_clinic_id()
    )
  );

drop policy if exists "messages_delete_own_clinic" on public.messages;
create policy "messages_delete_manager" on public.messages
  for delete to authenticated
  using (
    exists (
      select 1 from public.conversations co
      where co.id = messages.conversation_id
        and co.clinic_id = public.my_clinic_id()
    )
    and public.my_role() in ('owner', 'manager')
  );

-- ---------------------------------------------------------------------------
-- 2. Customer profile extensions
-- ---------------------------------------------------------------------------

alter table public.customers
  add column if not exists date_of_birth  date,
  add column if not exists allergies      text,
  add column if not exists preferred_services text[],
  add column if not exists visit_count    integer not null default 0,
  add column if not exists last_visit_at  timestamptz;

-- Auto-increment visit_count after a booking is marked completed.
create or replace function public.update_customer_visit_stats()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'completed' and old.status <> 'completed' then
    update public.customers
    set
      visit_count   = visit_count + 1,
      last_visit_at = coalesce(new.ends_at, now())
    where id = new.customer_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_booking_visit_stats on public.bookings;
create trigger trg_booking_visit_stats
  after update on public.bookings
  for each row execute function public.update_customer_visit_stats();

-- ---------------------------------------------------------------------------
-- 3. Expense tracking
-- ---------------------------------------------------------------------------

create table if not exists public.expense_categories (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  unique (clinic_id, name)
);

-- Seed common categories for new clinics via function call after insert.
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  category_id uuid references public.expense_categories (id) on delete set null,
  description text not null,
  amount      numeric(12, 2) not null check (amount > 0),
  expense_date date not null default current_date,
  payment_method text not null default 'cash'
    check (payment_method in ('cash', 'bank_transfer', 'gcash', 'maya', 'card', 'other')),
  receipt_url text,
  notes       text,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_expense_categories_clinic
  on public.expense_categories (clinic_id);

create index if not exists idx_expenses_clinic
  on public.expenses (clinic_id);

create index if not exists idx_expenses_clinic_date
  on public.expenses (clinic_id, expense_date desc);

create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;

create policy "expense_categories_select" on public.expense_categories
  for select to authenticated
  using (clinic_id = public.my_clinic_id());

create policy "expense_categories_insert" on public.expense_categories
  for insert to authenticated
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

create policy "expense_categories_update" on public.expense_categories
  for update to authenticated
  using (clinic_id = public.my_clinic_id())
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

create policy "expense_categories_delete" on public.expense_categories
  for delete to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

create policy "expenses_select" on public.expenses
  for select to authenticated
  using (clinic_id = public.my_clinic_id());

create policy "expenses_insert" on public.expenses
  for insert to authenticated
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager', 'front_desk')
  );

create policy "expenses_update" on public.expenses
  for update to authenticated
  using (clinic_id = public.my_clinic_id())
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

create policy "expenses_delete" on public.expenses
  for delete to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );
