-- Product metadata and stable Trendyol identity for the authenticated dashboard.
-- Existing product and price-history rows are preserved.
alter table public.tracked_products
  add column if not exists image_url text,
  add column if not exists trendyol_product_id text;

-- Backfill numeric product IDs from existing Trendyol URLs when available.
update public.tracked_products
set trendyol_product_id = substring(url from '-p-([0-9]+)')
where trendyol_product_id is null
  and url ~ '-p-[0-9]+';

create index if not exists tracked_products_owner_updated_idx
  on public.tracked_products (user_id, updated_at desc);

-- Prevent the same Trendyol product from being tracked twice by one account.
create unique index if not exists tracked_products_owner_trendyol_product_uidx
  on public.tracked_products (user_id, trendyol_product_id)
  where user_id is not null and trendyol_product_id is not null;
