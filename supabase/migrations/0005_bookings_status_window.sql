-- Clinic OS: booking end time, no-show status, and overlap prevention
-- Run in the Supabase SQL editor, or with `supabase db push`.

-- Stored end time, derived from the service duration at booking time.
alter table public.bookings
  add column if not exists ends_at timestamptz;

update public.bookings
set ends_at = starts_at
where ends_at is null;

alter table public.bookings
  alter column ends_at set not null;

-- Extend the status list with no_show.
alter table public.bookings
  drop constraint if exists bookings_status_check;

alter table public.bookings
  add constraint bookings_status_check
  check (status in ('pending', 'confirmed', 'completed', 'cancelled', 'no_show'));

-- Database-level overlap prevention per clinic: two bookings that are not
-- cancelled may not occupy the same time window. Cancelled rows free the slot.
-- btree_gist lets the GiST index handle the clinic_id equality column, and
-- && is the range operator GiST uses on tstzrange automatically.
create extension if not exists btree_gist;

drop index if exists idx_bookings_no_overlap;

create index idx_bookings_no_overlap
  on public.bookings using gist (
    clinic_id,
    tstzrange(starts_at, ends_at, '[)')
  )
  where (status <> 'cancelled');
