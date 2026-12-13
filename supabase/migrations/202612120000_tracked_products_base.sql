-- Bootstrap for the base table that the later migrations and both Edge Functions
-- expect but that was never committed to this repository.
--
-- Every statement is idempotent: on the live project (where the table already exists)
-- this file changes nothing. On a fresh project it creates the table the rest of the
-- migrations depend on. Verify the column list against the live schema with
--   supabase db diff --linked
-- and reconcile any difference before relying on this file.
create table if not exists public.tracked_products (
  id uuid primary key default gen_random_uuid(),
  title text,
  url text,
  current_price_tl numeric(12,2),
  target_price_tl numeric(12,2),
  tl_to_azn_rate numeric(10,4) not null default 0.05,
  last_notified_price_tl numeric(12,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tracked_products add column if not exists title text;
alter table public.tracked_products add column if not exists url text;
alter table public.tracked_products add column if not exists current_price_tl numeric(12,2);
alter table public.tracked_products add column if not exists target_price_tl numeric(12,2);
alter table public.tracked_products add column if not exists tl_to_azn_rate numeric(10,4) not null default 0.05;
alter table public.tracked_products add column if not exists last_notified_price_tl numeric(12,2);
alter table public.tracked_products add column if not exists updated_at timestamptz not null default now();
