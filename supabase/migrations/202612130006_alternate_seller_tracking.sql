-- Track seller-specific offers independently for the same Trendyol product.
-- Legacy rows keep merchant_id NULL and retain one-row-per-product uniqueness.
alter table public.tracked_products
  add column if not exists merchant_id text,
  add column if not exists merchant_name text;

drop index if exists public.tracked_products_owner_trendyol_product_uidx;

create unique index if not exists tracked_products_owner_product_legacy_uidx
  on public.tracked_products (user_id, trendyol_product_id)
  where user_id is not null
    and trendyol_product_id is not null
    and merchant_id is null;

create unique index if not exists tracked_products_owner_product_merchant_uidx
  on public.tracked_products (user_id, trendyol_product_id, merchant_id)
  where user_id is not null
    and trendyol_product_id is not null
    and merchant_id is not null;

create index if not exists tracked_products_owner_merchant_updated_idx
  on public.tracked_products (user_id, merchant_id, updated_at desc);
