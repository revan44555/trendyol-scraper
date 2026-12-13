-- The function EXECUTE privilege is the authorization boundary for this RPC.
-- Keep it limited to service_role; do not depend on the legacy JWT claim GUC.
create or replace function public.record_price_observation(
  p_product_id uuid,
  p_new_price_tl numeric,
  p_update_last_notified boolean,
  p_last_notified_price_tl numeric,
  p_notification jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  outbox_id uuid;
begin
  if p_notification is not null then
    insert into public.notification_outbox (
      event_key, product_id, user_id, notification_type, old_price_tl,
      new_price_tl, destination_chat_id, message_text
    ) values (
      p_notification->>'event_key',
      p_product_id,
      nullif(p_notification->>'user_id', '')::uuid,
      p_notification->>'notification_type',
      nullif(p_notification->>'old_price_tl', '')::numeric,
      p_new_price_tl,
      p_notification->>'destination_chat_id',
      p_notification->>'message_text'
    )
    on conflict (event_key) do nothing
    returning id into outbox_id;

    if outbox_id is null then
      select id into outbox_id
      from public.notification_outbox
      where event_key = p_notification->>'event_key';
    end if;
  end if;

  update public.tracked_products
  set current_price_tl = p_new_price_tl,
      updated_at = now(),
      last_notified_price_tl = case
        when p_update_last_notified then p_last_notified_price_tl
        else last_notified_price_tl
      end
  where id = p_product_id;

  if not found then
    raise exception 'tracked product not found';
  end if;

  insert into public.price_history (product_id, price_tl)
  values (p_product_id, p_new_price_tl);

  return jsonb_build_object('outbox_id', outbox_id);
end;
$$;

revoke all on function public.record_price_observation(uuid, numeric, boolean, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.record_price_observation(uuid, numeric, boolean, numeric, jsonb) to service_role;
