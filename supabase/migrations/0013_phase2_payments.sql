-- =============================================================================
-- Phase 2: Payments, E-wallet Config, Invoices, Receipts
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Payment configuration per clinic (stored server-side, never exposed to anon)
-- ---------------------------------------------------------------------------

alter table public.clinics
  add column if not exists gcash_qr_url        text,
  add column if not exists maya_qr_url         text,
  add column if not exists gcash_number        text,
  add column if not exists maya_number         text,
  add column if not exists bank_name           text,
  add column if not exists bank_account_name   text,
  add column if not exists bank_account_number text,
  add column if not exists paymongo_enabled    boolean not null default false,
  add column if not exists currency            text not null default 'PHP';

-- ---------------------------------------------------------------------------
-- Invoices — one per booking (or walk-in)
-- ---------------------------------------------------------------------------

create table if not exists public.invoices (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics (id) on delete cascade,
  booking_id      uuid references public.bookings (id) on delete set null,
  customer_id     uuid references public.customers (id) on delete set null,
  invoice_number  text not null,
  status          text not null default 'draft'
                  check (status in ('draft', 'sent', 'paid', 'void')),
  subtotal        numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount    numeric(12,2) not null default 0 check (total_amount >= 0),
  notes           text,
  due_date        date,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (clinic_id, invoice_number)
);

create index if not exists idx_invoices_clinic_id
  on public.invoices (clinic_id, created_at desc);

create index if not exists idx_invoices_booking_id
  on public.invoices (booking_id);

create trigger trg_invoices_updated_at
  before update on public.invoices
  for each row execute function public.set_updated_at();

-- Auto-generate invoice numbers: INV-YYYYMM-NNNN per clinic
create or replace function public.generate_invoice_number(p_clinic_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text := 'INV-' || to_char(now(), 'YYYYMM') || '-';
  v_next   int;
begin
  select coalesce(max(
    nullif(regexp_replace(invoice_number, '^INV-\d{6}-', ''), '')::int
  ), 0) + 1
  into v_next
  from public.invoices
  where clinic_id = p_clinic_id
    and invoice_number like v_prefix || '%';
  return v_prefix || lpad(v_next::text, 4, '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- Invoice line items
-- ---------------------------------------------------------------------------

create table if not exists public.invoice_items (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null references public.invoices (id) on delete cascade,
  description text not null,
  quantity    numeric(10,2) not null default 1 check (quantity > 0),
  unit_price  numeric(12,2) not null default 0 check (unit_price >= 0),
  amount      numeric(12,2) generated always as (quantity * unit_price) stored,
  created_at  timestamptz not null default now()
);

create index if not exists idx_invoice_items_invoice_id
  on public.invoice_items (invoice_id);

-- ---------------------------------------------------------------------------
-- Payments — one or more per invoice (split payment support)
-- ---------------------------------------------------------------------------

create table if not exists public.payments (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics (id) on delete cascade,
  invoice_id      uuid not null references public.invoices (id) on delete cascade,
  amount          numeric(12,2) not null check (amount > 0),
  payment_method  text not null
                  check (payment_method in (
                    'cash', 'gcash', 'maya', 'card',
                    'bank_transfer', 'paymongo', 'other'
                  )),
  reference_number text,                -- e-wallet ref, card auth code, etc.
  paymongo_id      text,                -- PayMongo payment intent / source ID
  paymongo_status  text,                -- pending, paid, failed
  notes            text,
  paid_at          timestamptz,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists idx_payments_clinic_id
  on public.payments (clinic_id, created_at desc);

create index if not exists idx_payments_invoice_id
  on public.payments (invoice_id);

create trigger trg_payments_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

-- Mark invoice paid when total payments cover total amount
create or replace function public.sync_invoice_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total   numeric(12,2);
  v_paid    numeric(12,2);
  v_status  text;
begin
  select total_amount into v_total
  from public.invoices
  where id = new.invoice_id;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where invoice_id = new.invoice_id
    and coalesce(paymongo_status, 'paid') = 'paid';

  if v_paid >= v_total and v_total > 0 then
    v_status := 'paid';
  else
    select status into v_status from public.invoices where id = new.invoice_id;
    if v_status = 'paid' then v_status := 'sent'; end if;
  end if;

  update public.invoices
  set status = v_status, updated_at = now()
  where id = new.invoice_id and status <> 'void';

  return new;
end;
$$;

drop trigger if exists trg_sync_invoice_status on public.payments;
create trigger trg_sync_invoice_status
  after insert or update on public.payments
  for each row execute function public.sync_invoice_status();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.invoices      enable row level security;
alter table public.invoice_items enable row level security;
alter table public.payments      enable row level security;

-- invoices
create policy "invoices_select" on public.invoices
  for select to authenticated
  using (clinic_id = public.my_clinic_id());

create policy "invoices_insert" on public.invoices
  for insert to authenticated
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager', 'front_desk')
  );

create policy "invoices_update" on public.invoices
  for update to authenticated
  using (clinic_id = public.my_clinic_id())
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager', 'front_desk')
  );

create policy "invoices_delete" on public.invoices
  for delete to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );

-- invoice_items
create policy "invoice_items_select" on public.invoice_items
  for select to authenticated
  using (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_items.invoice_id
        and i.clinic_id = public.my_clinic_id()
    )
  );

create policy "invoice_items_insert" on public.invoice_items
  for insert to authenticated
  with check (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_id
        and i.clinic_id = public.my_clinic_id()
    )
    and public.my_role() in ('owner', 'manager', 'front_desk')
  );

create policy "invoice_items_update" on public.invoice_items
  for update to authenticated
  using (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_items.invoice_id
        and i.clinic_id = public.my_clinic_id()
    )
  );

create policy "invoice_items_delete" on public.invoice_items
  for delete to authenticated
  using (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_items.invoice_id
        and i.clinic_id = public.my_clinic_id()
    )
    and public.my_role() in ('owner', 'manager')
  );

-- payments
create policy "payments_select" on public.payments
  for select to authenticated
  using (clinic_id = public.my_clinic_id());

create policy "payments_insert" on public.payments
  for insert to authenticated
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager', 'front_desk')
  );

create policy "payments_update" on public.payments
  for update to authenticated
  using (clinic_id = public.my_clinic_id())
  with check (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager', 'front_desk')
  );

create policy "payments_delete" on public.payments
  for delete to authenticated
  using (
    clinic_id = public.my_clinic_id()
    and public.my_role() in ('owner', 'manager')
  );
