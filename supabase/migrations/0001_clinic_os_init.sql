-- Clinic OS: initial schema
-- Run this in the Supabase SQL editor, or with the Supabase CLI:
--   supabase db push
-- Every row in services, customers and bookings belongs to a clinic via clinic_id.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- clinics
-- ---------------------------------------------------------------------------

create table public.clinics (
  id            uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users (id) on delete set null default auth.uid(),
  name          text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger trg_clinics_updated_at
  before update on public.clinics
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- services
-- ---------------------------------------------------------------------------

create table public.services (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references public.clinics (id) on delete cascade,
  name             text not null,
  description      text,
  duration_minutes integer not null default 30 check (duration_minutes > 0),
  price            numeric(10, 2) not null default 0 check (price >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, clinic_id)
);

create index idx_services_clinic_id on public.services (clinic_id);

create trigger trg_services_updated_at
  before update on public.services
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- customers
-- ---------------------------------------------------------------------------

create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  full_name  text not null,
  phone      text,
  email      text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, clinic_id)
);

create index idx_customers_clinic_id on public.customers (clinic_id);

create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- bookings
-- ---------------------------------------------------------------------------

create table public.bookings (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  customer_id uuid not null,
  service_id  uuid not null,
  starts_at   timestamptz not null,
  status      text not null default 'pending'
              check (status in ('pending', 'confirmed', 'cancelled', 'completed')),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Composite foreign keys guarantee a booking can only reference a customer and
-- a service that belong to the same clinic as the booking itself.
alter table public.bookings
  add constraint fk_bookings_customer
  foreign key (clinic_id, customer_id)
  references public.customers (clinic_id, id)
  on delete cascade;

alter table public.bookings
  add constraint fk_bookings_service
  foreign key (clinic_id, service_id)
  references public.services (clinic_id, id)
  on delete restrict;

create index idx_bookings_clinic_id on public.bookings (clinic_id);
create index idx_bookings_clinic_starts_at on public.bookings (clinic_id, starts_at);

create trigger trg_bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- The service role key bypasses RLS and must only be used on the server.
-- Authenticated users can only reach rows of clinics they own; RLS on the
-- child tables resolves ownership through their clinic_id.
-- ---------------------------------------------------------------------------

alter table public.clinics    enable row level security;
alter table public.services  enable row level security;
alter table public.customers enable row level security;
alter table public.bookings  enable row level security;

-- clinics: owners manage their own clinic
create policy "clinics_select_own" on public.clinics
  for select to authenticated
  using (owner_user_id = auth.uid());

create policy "clinics_insert_own" on public.clinics
  for insert to authenticated
  with check (owner_user_id = auth.uid());

create policy "clinics_update_own" on public.clinics
  for update to authenticated
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid());

create policy "clinics_delete_own" on public.clinics
  for delete to authenticated
  using (owner_user_id = auth.uid());

-- services: clinic ownership via parent clinic
create policy "services_select_own_clinic" on public.services
  for select to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = services.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "services_insert_own_clinic" on public.services
  for insert to authenticated
  with check (
    exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "services_update_own_clinic" on public.services
  for update to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = services.clinic_id
        and c.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "services_delete_own_clinic" on public.services
  for delete to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = services.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

-- customers: clinic ownership via parent clinic
create policy "customers_select_own_clinic" on public.customers
  for select to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = customers.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "customers_insert_own_clinic" on public.customers
  for insert to authenticated
  with check (
    exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "customers_update_own_clinic" on public.customers
  for update to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = customers.clinic_id
        and c.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "customers_delete_own_clinic" on public.customers
  for delete to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = customers.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

-- bookings: clinic ownership via parent clinic
create policy "bookings_select_own_clinic" on public.bookings
  for select to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = bookings.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "bookings_insert_own_clinic" on public.bookings
  for insert to authenticated
  with check (
    exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "bookings_update_own_clinic" on public.bookings
  for update to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = bookings.clinic_id
        and c.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "bookings_delete_own_clinic" on public.bookings
  for delete to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = bookings.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );
