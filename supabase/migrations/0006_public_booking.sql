-- Clinic OS: public booking page support
-- Run in the Supabase SQL editor, or with `supabase db push`.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.clinics
  add column if not exists slug text,
  add column if not exists timezone text not null default 'Asia/Jakarta';

alter table public.bookings
  add column if not exists appointment_consent boolean not null default false;

-- Backfill unique slugs from the clinic name plus a short id hash.
update public.clinics
set slug =
  regexp_replace(
    lower(trim(coalesce(slug, name))),
    '[^a-z0-9]+',
    '-',
    'g'
  )
  || '-' || substr(md5(id::text), 1, 6)
where slug is null;

update public.clinics
set slug = regexp_replace(slug, '^-+|-+$', '', 'g');

create unique index if not exists idx_clinics_slug
  on public.clinics (slug)
  where slug is not null;

alter table public.clinics
  add constraint clinics_slug_format
  check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- ---------------------------------------------------------------------------
-- Anonymous access, scoped to published clinics and their public columns.
-- Dashboard rows stay owner-only; anon never selects customers or bookings.
-- ---------------------------------------------------------------------------

create policy "clinics_select_public" on public.clinics
  for select to anon
  using (slug is not null);

create policy "services_select_public" on public.services
  for select to anon
  using (
    exists (
      select 1 from public.clinics c
      where c.id = services.clinic_id
        and c.slug is not null
    )
  );

-- Public page only needs these columns; revoke the broad default select.
revoke select on public.clinics from anon;
grant select (id, slug, name, description, logo_url, operating_hours, timezone)
  on public.clinics to anon;

revoke select on public.services from anon;
grant select (id, clinic_id, name, description, duration_minutes, price, is_active)
  on public.services to anon;

revoke select on public.customers from anon;
revoke select on public.bookings from anon;

-- ---------------------------------------------------------------------------
-- Availability: open/close for the requested day plus free time slots.
-- SECURITY DEFINER reads bookings without exposing them to the caller.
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

    if v_start > now() and not exists (
      select 1 from public.bookings b
      where b.clinic_id = v_clinic_id
        and b.status <> 'cancelled'
        and v_start < b.ends_at
        and v_end > b.starts_at
    ) then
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
-- Booking creation with full server-side validation. Returns a short
-- reference number; anonymous callers never receive other customers' data.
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

  return jsonb_build_object(
    'ok', true,
    'reference', upper(substr(md5(v_booking_id::text), 1, 8))
  );
end;
$$;

-- Callable by the public site with the anon key only.
grant execute on function public.clinic_booking_slots(text, uuid, date) to anon;
grant execute on function public.clinic_create_booking(
  text, uuid, timestamptz, timestamptz, text, text, text, boolean, boolean, boolean
) to anon;
