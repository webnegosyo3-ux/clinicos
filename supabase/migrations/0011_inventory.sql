-- Clinic OS: basic inventory and logistics foundation.
-- The existing single-branch tenant is public.clinics.id. Inventory access
-- follows the same ownership check used by the other clinic-scoped tables.

create table if not exists public.inventory_categories (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.clinics (id) on delete cascade,
  name        text not null,
  description text,
  created_at  timestamptz not null default now(),
  unique (id, tenant_id)
);

create table if not exists public.inventory_items (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.clinics (id) on delete cascade,
  category_id    uuid,
  name           text not null,
  sku            text,
  description    text,
  unit           text not null,
  current_stock  numeric not null default 0 check (current_stock >= 0),
  minimum_stock  numeric not null default 0 check (minimum_stock >= 0),
  cost_per_unit  numeric not null default 0 check (cost_per_unit >= 0),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, tenant_id),
  constraint fk_inventory_items_category
    foreign key (category_id, tenant_id)
    references public.inventory_categories (id, tenant_id)
    on delete set null (category_id)
);

create table if not exists public.inventory_transactions (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.clinics (id) on delete cascade,
  inventory_item_id uuid not null,
  transaction_type  text not null
                    check (transaction_type in ('stock_in', 'stock_out', 'adjustment', 'restock')),
  quantity          numeric not null check (quantity > 0),
  previous_stock    numeric not null check (previous_stock >= 0),
  new_stock         numeric not null check (new_stock >= 0),
  notes             text,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  constraint fk_inventory_transactions_item
    foreign key (inventory_item_id, tenant_id)
    references public.inventory_items (id, tenant_id)
    on delete cascade
);

create index if not exists idx_inventory_categories_tenant_id
  on public.inventory_categories (tenant_id);
create index if not exists idx_inventory_items_tenant_id
  on public.inventory_items (tenant_id);
create index if not exists idx_inventory_items_category_id
  on public.inventory_items (category_id);
create unique index if not exists idx_inventory_items_tenant_sku
  on public.inventory_items (tenant_id, sku)
  where sku is not null;
create index if not exists idx_inventory_transactions_tenant_id
  on public.inventory_transactions (tenant_id);
create index if not exists idx_inventory_transactions_item_id
  on public.inventory_transactions (inventory_item_id);

drop trigger if exists trg_inventory_items_updated_at on public.inventory_items;
create trigger trg_inventory_items_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

alter table public.inventory_categories enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_transactions enable row level security;

drop policy if exists inventory_categories_select_own_tenant on public.inventory_categories;
create policy inventory_categories_select_own_tenant on public.inventory_categories
  for select to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_categories.tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_categories_insert_own_tenant on public.inventory_categories;
create policy inventory_categories_insert_own_tenant on public.inventory_categories
  for insert to authenticated
  with check (exists (
    select 1 from public.clinics c
    where c.id = tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_categories_update_own_tenant on public.inventory_categories;
create policy inventory_categories_update_own_tenant on public.inventory_categories
  for update to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_categories.tenant_id
      and c.owner_user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.clinics c
    where c.id = tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_categories_delete_own_tenant on public.inventory_categories;
create policy inventory_categories_delete_own_tenant on public.inventory_categories
  for delete to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_categories.tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_items_select_own_tenant on public.inventory_items;
create policy inventory_items_select_own_tenant on public.inventory_items
  for select to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_items.tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_items_insert_own_tenant on public.inventory_items;
create policy inventory_items_insert_own_tenant on public.inventory_items
  for insert to authenticated
  with check (exists (
    select 1 from public.clinics c
    where c.id = tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_items_update_own_tenant on public.inventory_items;
create policy inventory_items_update_own_tenant on public.inventory_items
  for update to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_items.tenant_id
      and c.owner_user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.clinics c
    where c.id = tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_items_delete_own_tenant on public.inventory_items;
create policy inventory_items_delete_own_tenant on public.inventory_items
  for delete to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_items.tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_transactions_select_own_tenant on public.inventory_transactions;
create policy inventory_transactions_select_own_tenant on public.inventory_transactions
  for select to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_transactions.tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_transactions_insert_own_tenant on public.inventory_transactions;
create policy inventory_transactions_insert_own_tenant on public.inventory_transactions
  for insert to authenticated
  with check (exists (
    select 1 from public.clinics c
    where c.id = tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_transactions_update_own_tenant on public.inventory_transactions;
create policy inventory_transactions_update_own_tenant on public.inventory_transactions
  for update to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_transactions.tenant_id
      and c.owner_user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.clinics c
    where c.id = tenant_id
      and c.owner_user_id = auth.uid()
  ));

drop policy if exists inventory_transactions_delete_own_tenant on public.inventory_transactions;
create policy inventory_transactions_delete_own_tenant on public.inventory_transactions
  for delete to authenticated
  using (exists (
    select 1 from public.clinics c
    where c.id = inventory_transactions.tenant_id
      and c.owner_user_id = auth.uid()
  ));
