-- Clinic OS: real overlap enforcement and automatic clinic slugs
-- Run in the Supabase SQL editor, or with `supabase db push`.
--
-- 0005 shipped a plain GiST index named idx_bookings_no_overlap, but a plain
-- index does not stop conflicting rows; only an EXCLUDE constraint does. This
-- migration replaces the index with a real exclusion constraint, generates a
-- slug when a clinic is created without one, and maps the exclusion violation
-- in clinic_create_booking to the existing 'slot_taken' result.

-- ---------------------------------------------------------------------------
-- Guard: an EXCLUDE constraint cannot be created while overlapping rows exist.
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
      'Cannot add bookings_no_overlap: % overlapping booking pair(s) exist. Resolve them, then re-run.',
      v_conflicts;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Bookings: replace the advisory index with an enforced exclusion constraint.
-- Two non-cancelled bookings of the same clinic may not share a time window.
-- ---------------------------------------------------------------------------
create extension if not exists btree_gist;

drop index if exists public.idx_bookings_no_overlap;

alter table public.bookings
  drop constraint if exists bookings_no_overlap;

alter table public.bookings
  add constraint bookings_no_overlap
  exclude using gist (
    clinic_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status <> 'cancelled');

-- ---------------------------------------------------------------------------
-- Clinics: derive a unique slug from the name when none is supplied.
-- Existing slugs are preserved; an explicit slug still wins.
-- ---------------------------------------------------------------------------
create or replace function public.clinics_set_slug()
returns trigger
language plpgsql
as $$
declare
  v_base text;
  v_candidate text;
  v_suffix int := 1;
begin
  if coalesce(btrim(new.slug), '') = '' then
    v_base := regexp_replace(lower(btrim(new.name)), '[^a-z0-9]+', '-', 'g');
    v_base := regexp_replace(v_base, '^-+|-+$', '', 'g');
    v_base := left(v_base, 40);

    if v_base = '' then
      v_base := 'clinic';
    end if;

    v_candidate := v_base;

    while exists (
      select 1 from public.clinics c
      where c.slug = v_candidate
        and c.id <> new.id
    ) loop
      v_suffix := v_suffix + 1;
      v_candidate := v_base || '-' || v_suffix;
    end loop;

    new.slug := v_candidate;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_clinics_set_slug on public.clinics;

create trigger trg_clinics_set_slug
  before insert or update of name, slug on public.clinics
  for each row execute function public.clinics_set_slug();

-- ---------------------------------------------------------------------------
-- Booking creation: keep all validation, but let the exclusion constraint be
-- the authoritative race-free guard. The customer write and the booking insert
-- sit in one subtransaction, so a rejected booking leaves no customer behind.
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

  if exists (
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
  -- marketing consent is only ever turned on explicitly.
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
      clinic_id, customer_id, service_id, starts_at, ends_at, status,
      appointment_consent
    ) values (
      v_clinic_id, v_customer_id, p_service_id, p_starts_at, p_ends_at, 'pending',
      true
    )
    returning id into v_booking_id;
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'error', 'slot_taken');
  end;

  return jsonb_build_object(
    'ok', true,
    'reference', upper(substr(md5(v_booking_id::text), 1, 8))
  );
end;
$$;

grant execute on function public.clinic_create_booking(
  text, uuid, timestamptz, timestamptz, text, text, text, boolean, boolean, boolean
) to anon;
