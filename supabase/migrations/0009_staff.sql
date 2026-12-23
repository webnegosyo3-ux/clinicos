-- Clinic OS: staff assignment
-- Run in the Supabase SQL editor, or with `supabase db push`.
--
-- Adds a staff table so a booking can be assigned to a stylist/therapist. When
-- a clinic has no active staff, booking behaves exactly as before (one booking
-- per time window); availability and the overlap guard become per-staff only
-- once staff exist.

-- ---------------------------------------------------------------------------
-- Guard: an EXCLUDE constraint cannot be built while overlapping rows exist.
-- Every existing booking is unassigned, so a per-clinic check is correct here.
-- ---------------------------------------------------------------------------
do $$
declare
  v_conflicts integer;
begin
  select count(*) into v_conflicts
  from public.bookings a
  join public.bookings b
    on a.clinic_id = b.clinic_id
   and a.id < b.id
   and a.status <> 'cancelled'
   and b.status <> 'cancelled'
   and a.starts_at < b.ends_at
   and a.ends_at > b.starts_at;

  if v_conflicts > 0 then
    raise exception
      'Cannot (re)create bookings_no_overlap: % overlapping booking pair(s) exist. Resolve them, then re-run.',
      v_conflicts;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- staff
-- ---------------------------------------------------------------------------
create table if not exists public.staff (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  full_name  text not null,
  role       text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, clinic_id)
);

create index if not exists idx_staff_clinic_id on public.staff (clinic_id);

create trigger trg_staff_updated_at
  before update on public.staff
  for each row execute function public.set_updated_at();

alter table public.staff enable row level security;

create policy "staff_select_own_clinic" on public.staff
  for select to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = staff.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "staff_insert_own_clinic" on public.staff
  for insert to authenticated
  with check (
    exists (
      select 1 from public.clinics c
      where c.id = clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "staff_update_own_clinic" on public.staff
  for update to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = staff.clinic_id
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

create policy "staff_delete_own_clinic" on public.staff
  for delete to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = staff.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- bookings.staff_id (optional assignment). The composite foreign key keeps a
-- booking's staff inside the same clinic.
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists staff_id uuid;

alter table public.bookings
  drop constraint if exists fk_bookings_staff;

alter table public.bookings
  add constraint fk_bookings_staff
  foreign key (clinic_id, staff_id)
  references public.staff (clinic_id, id)
  on delete restrict;

create index if not exists idx_bookings_staff_id on public.bookings (staff_id);

-- ---------------------------------------------------------------------------
-- Overlap guard: per staff when assigned, per clinic when unassigned.
-- ---------------------------------------------------------------------------
create extension if not exists btree_gist;

drop index if exists public.idx_bookings_no_overlap;

alter table public.bookings
  drop constraint if exists bookings_no_overlap;

alter table public.bookings
  add constraint bookings_no_overlap
  exclude using gist (
    clinic_id with =,
    coalesce(staff_id, '00000000-0000-0000-0000-000000000000'::uuid) with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status <> 'cancelled');

-- ---------------------------------------------------------------------------
-- Availability: a window is bookable while fewer than the number of active
-- staff are already booked into it. With no staff, capacity is a single slot.
-- ---------------------------------------------------------------------------
create or replace function public.clinic_booking_slots(
  p_slug text,
  p_service_id uuid,
  p_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic_id uuid;
  v_hours jsonb;
  v_timezone text;
  v_duration int;
  v_capacity int;
  v_key text;
  v_day jsonb;
  v_open text;
  v_close text;
  v_open_min int;
  v_close_min int;
  v_step int := 15;
  v_minutes int;
  v_local timestamp;
  v_start timestamptz;
  v_end timestamptz;
  v_slots jsonb := '[]'::jsonb;
begin
  select c.id, c.operating_hours, coalesce(c.timezone, 'Asia/Jakarta')
    into v_clinic_id, v_hours, v_timezone
  from public.clinics c
  where c.slug = p_slug;

  if v_clinic_id is null then
    return jsonb_build_object('error', 'clinic_not_found');
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = p_service_id
    and s.clinic_id = v_clinic_id
    and s.is_active;

  if v_duration is null then
    return jsonb_build_object('error', 'service_not_available');
  end if;

  if p_date < current_date then
    return jsonb_build_object('error', 'date_in_past');
  end if;

  select count(*) into v_capacity
  from public.staff s
  where s.clinic_id = v_clinic_id
    and s.is_active;

  if v_capacity < 1 then
    v_capacity := 1;
  end if;

  v_key := (array[
    'monday','tuesday','wednesday','thursday','friday','saturday','sunday'
  ])[extract(isodow from p_date)::int];

  v_day := coalesce(v_hours -> v_key, '{}'::jsonb);

  if coalesce((v_day ->> 'closed')::boolean, true) then
    return jsonb_build_object('closed', true, 'slots', '[]'::jsonb);
  end if;

  v_open := coalesce(v_day ->> 'open', '09:00');
  v_close := coalesce(v_day ->> 'close', '17:00');
  v_open_min := split_part(v_open, ':', 1)::int * 60 + split_part(v_open, ':', 2)::int;
  v_close_min := split_part(v_close, ':', 1)::int * 60 + split_part(v_close, ':', 2)::int;

  v_minutes := v_open_min;
  while v_minutes + v_duration <= v_close_min loop
    v_local := p_date + make_interval(mins => v_minutes);
    v_start := timezone(v_timezone, v_local);
    v_end := v_start + make_interval(mins => v_duration);

    if v_start > now() and (
      select count(*) from public.bookings b
      where b.clinic_id = v_clinic_id
        and b.status <> 'cancelled'
        and v_start < b.ends_at
        and v_end > b.starts_at
    ) < v_capacity then
      v_slots := v_slots || jsonb_build_array(
        jsonb_build_object(
          'starts_at', v_start,
          'ends_at', v_end,
          'label', to_char(v_local, 'HH24:MI')
        )
      );
    end if;

    v_minutes := v_minutes + v_step;
  end loop;

  return jsonb_build_object(
    'closed', false,
    'open', v_open,
    'close', v_close,
    'slots', v_slots
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking creation: identical validation, but when staff exist the booking is
-- assigned to the first free active staff member; if none is free the slot is
-- taken. With no staff it keeps the single-capacity behaviour.
-- ---------------------------------------------------------------------------
create or replace function public.clinic_create_booking(
  p_slug text,
  p_service_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_full_name text,
  p_phone text,
  p_email text,
  p_appointment_consent boolean,
  p_sms_consent boolean,
  p_email_consent boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic_id uuid;
  v_timezone text;
  v_duration int;
  v_hours jsonb;
  v_local_start timestamp;
  v_local_end timestamp;
  v_key text;
  v_day jsonb;
  v_open text;
  v_close text;
  v_staff_id uuid;
  v_staff_name text;
  v_customer_id uuid;
  v_booking_id uuid;
begin
  select c.id, c.operating_hours, coalesce(c.timezone, 'Asia/Jakarta')
    into v_clinic_id, v_hours, v_timezone
  from public.clinics c
  where c.slug = p_slug;

  if v_clinic_id is null then
    return jsonb_build_object('ok', false, 'error', 'clinic_not_found');
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = p_service_id
    and s.clinic_id = v_clinic_id
    and s.is_active;

  if v_duration is null then
    return jsonb_build_object('ok', false, 'error', 'service_not_available');
  end if;

  if p_starts_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'slot_in_past');
  end if;

  if p_ends_at - p_starts_at <> make_interval(mins => v_duration) then
    return jsonb_build_object('ok', false, 'error', 'invalid_duration');
  end if;

  v_local_start := p_starts_at at time zone v_timezone;
  v_local_end := p_ends_at at time zone v_timezone;

  v_key := (array[
    'monday','tuesday','wednesday','thursday','friday','saturday','sunday'
  ])[extract(isodow from v_local_start::date)::int];

  v_day := coalesce(v_hours -> v_key, '{}'::jsonb);

  if coalesce((v_day ->> 'closed')::boolean, true) then
    return jsonb_build_object('ok', false, 'error', 'clinic_closed');
  end if;

  v_open := coalesce(v_day ->> 'open', '09:00');
  v_close := coalesce(v_day ->> 'close', '17:00');

  if to_char(v_local_start, 'HH24:MI') < v_open
     or to_char(v_local_end, 'HH24:MI') > v_close then
    return jsonb_build_object('ok', false, 'error', 'outside_operating_hours');
  end if;

  -- Assign a free staff member, or fall back to the single-capacity rule.
  if exists (
    select 1 from public.staff s
    where s.clinic_id = v_clinic_id
      and s.is_active
  ) then
    select s.id, s.full_name into v_staff_id, v_staff_name
    from public.staff s
    where s.clinic_id = v_clinic_id
      and s.is_active
      and not exists (
        select 1 from public.bookings b
        where b.clinic_id = v_clinic_id
          and b.staff_id = s.id
          and b.status <> 'cancelled'
          and p_starts_at < b.ends_at
          and p_ends_at > b.starts_at
      )
    order by s.created_at
    limit 1;

    if v_staff_id is null then
      return jsonb_build_object('ok', false, 'error', 'slot_taken');
    end if;
  elsif exists (
    select 1 from public.bookings b
    where b.clinic_id = v_clinic_id
      and b.status <> 'cancelled'
      and p_starts_at < b.ends_at
      and p_ends_at > b.starts_at
  ) then
    return jsonb_build_object('ok', false, 'error', 'slot_taken');
  end if;

  if coalesce(btrim(p_full_name), '') = ''
     or coalesce(btrim(p_phone), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_customer_info');
  end if;

  if p_email is not null and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;

  if coalesce(p_appointment_consent, false) is not true then
    return jsonb_build_object('ok', false, 'error', 'appointment_consent_required');
  end if;

  -- Reuse the clinic's customer record when the phone or email matches;
  -- marketing consent is only ever turned on explicitly. The customer write and
  -- the booking insert share one subtransaction, so a rejected booking leaves
  -- no customer behind.
  begin
    select c.id into v_customer_id
    from public.customers c
    where c.clinic_id = v_clinic_id
      and (
        (p_email is not null and lower(c.email) = lower(p_email))
        or c.phone = btrim(p_phone)
      )
    order by c.created_at
    limit 1;

    if v_customer_id is null then
      insert into public.customers (
        clinic_id, full_name, phone, email, sms_consent, email_consent
      ) values (
        v_clinic_id,
        btrim(p_full_name),
        btrim(p_phone),
        coalesce(nullif(btrim(p_email), ''), null),
        coalesce(p_sms_consent, false),
        coalesce(p_email_consent, false)
      )
      returning id into v_customer_id;
    else
      if coalesce(p_sms_consent, false) then
        update public.customers set sms_consent = true where id = v_customer_id;
      end if;
      if coalesce(p_email_consent, false) then
        update public.customers set email_consent = true where id = v_customer_id;
      end if;
    end if;

    insert into public.bookings (
      clinic_id, customer_id, service_id, staff_id, starts_at, ends_at, status,
      appointment_consent
    ) values (
      v_clinic_id, v_customer_id, p_service_id, v_staff_id, p_starts_at, p_ends_at,
      'pending', true
    )
    returning id into v_booking_id;
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'error', 'slot_taken');
  end;

  return jsonb_build_object(
    'ok', true,
    'reference', upper(substr(md5(v_booking_id::text), 1, 8)),
    'staff_name', v_staff_name
  );
end;
$$;

grant execute on function public.clinic_booking_slots(text, uuid, date) to anon;
grant execute on function public.clinic_create_booking(
  text, uuid, timestamptz, timestamptz, text, text, text, boolean, boolean, boolean
) to anon;
