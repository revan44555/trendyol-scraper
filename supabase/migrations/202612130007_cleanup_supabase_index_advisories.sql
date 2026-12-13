-- Remove the redundant price-history index while retaining the original
-- product_id + recorded_at DESC index created by 202612130001.
drop index if exists public.idx_price_history_product_date;

-- Support the notification_outbox.user_id foreign-key lookup and ON DELETE SET NULL.
create index if not exists notification_outbox_user_id_idx
  on public.notification_outbox (user_id);
