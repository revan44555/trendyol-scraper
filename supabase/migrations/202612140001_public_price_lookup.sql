-- Read-only, anonymous price lookup for the public Fiyat Radarı site.
-- Exposes only product display fields and price history. No user_id, product
-- URL, target price or notification data leaves the database.
-- Not applied yet: review, then apply with the normal migration flow.

create or replace function public.public_search_products(q text default '', lim int default 24)
returns table (
  id uuid,
  title text,
  image_url text,
  merchant_name text,
  current_price_tl numeric,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.title, p.image_url, p.merchant_name, p.current_price_tl, p.updated_at
  from public.tracked_products p
  where p.current_price_tl is not null
    and (
      coalesce(q, '') = ''
      or p.title ilike '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    )
  order by p.updated_at desc
  limit least(greatest(coalesce(lim, 24), 1), 50);
$$;

create or replace function public.public_get_product(pid uuid)
returns table (
  id uuid,
  title text,
  image_url text,
  merchant_name text,
  current_price_tl numeric,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.title, p.image_url, p.merchant_name, p.current_price_tl, p.updated_at
  from public.tracked_products p
  where p.id = pid
  limit 1;
$$;

create or replace function public.public_product_history(pid uuid, days int default 90)
returns table (
  recorded_at timestamptz,
  price_tl numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select h.recorded_at, h.price_tl
  from public.price_history h
  where h.product_id = pid
    and h.recorded_at >= now() - make_interval(days => least(greatest(coalesce(days, 90), 1), 365))
  order by h.recorded_at asc
  limit 5000;
$$;

revoke all on function public.public_search_products(text, int) from public;
revoke all on function public.public_get_product(uuid) from public;
revoke all on function public.public_product_history(uuid, int) from public;

grant execute on function public.public_search_products(text, int) to anon, authenticated;
grant execute on function public.public_get_product(uuid) to anon, authenticated;
grant execute on function public.public_product_history(uuid, int) to anon, authenticated;
