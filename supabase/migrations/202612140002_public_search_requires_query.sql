-- The public site no longer lists every tracked product. A search needs at
-- least two characters; an empty query returns nothing. Applied to the live
-- project as public_search_requires_query.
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
    and length(btrim(coalesce(q, ''))) >= 2
    and p.title ilike '%' || replace(replace(replace(btrim(q), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by p.updated_at desc
  limit least(greatest(coalesce(lim, 24), 1), 50);
$$;
