-- Durable notification queue for price alerts. Browser roles must never read or
-- mutate message payloads, chat destinations, or delivery state.
create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  product_id uuid not null references public.tracked_products(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  notification_type text not null check (notification_type in ('target', 'price_change')),
  old_price_tl numeric(12,2),
  new_price_tl numeric(12,2) not null,
  destination_chat_id text not null,
  message_text text not null,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent')),
  attempts integer not null default 0 check (attempts >= 0),
  lease_expires_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists notification_outbox_product_pending_idx
  on public.notification_outbox (product_id, created_at)
  where status <> 'sent';

alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from anon, authenticated;
grant all on public.notification_outbox to service_role;

-- Atomically persist the alert event, latest product snapshot, target-alert marker,
-- and history point. The outbox survives a Telegram/API interruption.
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
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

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

-- Claim a pending event atomically. A crashed worker's lease can be reclaimed
-- after two minutes; Telegram does not offer an idempotency key, so the narrow
-- send-success/mark-sent-failure window remains at-least-once.
create or replace function public.claim_notification_outbox(p_outbox_id uuid)
returns setof public.notification_outbox
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.notification_outbox
  set status = 'sending',
      attempts = attempts + 1,
      lease_expires_at = now() + interval '2 minutes',
      updated_at = now()
  where id = p_outbox_id
    and (
      status = 'pending'
      or (status = 'sending' and lease_expires_at < now())
    )
  returning *;
$$;

revoke all on function public.claim_notification_outbox(uuid) from public, anon, authenticated;
grant execute on function public.claim_notification_outbox(uuid) to service_role;
