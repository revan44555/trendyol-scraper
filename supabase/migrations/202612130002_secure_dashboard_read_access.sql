-- Secure, read-only dashboard access for signed-in users.
-- Existing tracked_products rows remain unassigned (user_id NULL) until the
-- owner explicitly claims them. No data is made public by this migration.

alter table public.tracked_products
  add column if not exists user_id uuid references auth.users(id) on delete cascade;

create index if not exists tracked_products_user_id_idx
  on public.tracked_products (user_id);

-- Normalize the history timestamp name across older and current deployments.
do $$
declare
  has_recorded_at boolean;
  has_checked_at boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'price_history'
      and column_name = 'recorded_at'
  ) into has_recorded_at;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'price_history'
      and column_name = 'checked_at'
  ) into has_checked_at;

  if has_checked_at and not has_recorded_at then
    alter table public.price_history rename column checked_at to recorded_at;
  elsif not has_recorded_at and not has_checked_at then
    alter table public.price_history
      add column recorded_at timestamptz not null default now();
  end if;
end $$;

alter table public.price_history
  alter column recorded_at set default now();

create index if not exists price_history_product_recorded_idx
  on public.price_history (product_id, recorded_at desc);

-- Add missing integrity constraints without failing deployment on legacy rows.
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.conrelid = 'public.price_history'::regclass
      and c.contype = 'f'
      and a.attname = 'product_id'
      and c.confrelid = 'public.tracked_products'::regclass
  ) then
    alter table public.price_history
      add constraint price_history_product_id_fkey
      foreign key (product_id) references public.tracked_products(id)
      on delete cascade not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.price_history'::regclass
      and conname = 'price_history_price_tl_positive'
  ) then
    alter table public.price_history
      add constraint price_history_price_tl_positive
      check (price_tl > 0) not valid;
  end if;
end $$;

alter table public.tracked_products enable row level security;
alter table public.price_history enable row level security;

drop policy if exists "Users can read their tracked products" on public.tracked_products;
create policy "Users can read their tracked products"
  on public.tracked_products
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can read their product price history" on public.price_history;
create policy "Users can read their product price history"
  on public.price_history
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.tracked_products p
      where p.id = price_history.product_id
        and p.user_id = (select auth.uid())
    )
  );

-- Browser dashboard is intentionally read-only in this phase.
revoke all on public.tracked_products from anon;
revoke all on public.price_history from anon;
revoke insert, update, delete on public.tracked_products from authenticated;
revoke insert, update, delete on public.price_history from authenticated;
grant select on public.tracked_products to authenticated;
grant select on public.price_history to authenticated;
