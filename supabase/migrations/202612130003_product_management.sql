-- Product metadata required by the authenticated dashboard.
-- Existing product and price-history rows are preserved.
alter table public.tracked_products
  add column if not exists image_url text;

create index if not exists tracked_products_owner_updated_idx
  on public.tracked_products (user_id, updated_at desc);
