-- Per-user Telegram destinations. Chat IDs are written only after a private-chat
-- /start challenge issued by an authenticated dashboard session is redeemed.
create table if not exists public.telegram_link_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.telegram_chat_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  chat_id text not null unique,
  telegram_username text,
  first_name text,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists telegram_link_tokens_expiry_idx
  on public.telegram_link_tokens (expires_at);

alter table public.telegram_link_tokens enable row level security;
alter table public.telegram_chat_links enable row level security;

-- No browser-side access: only service-role Edge Functions can create or inspect links.
revoke all on public.telegram_link_tokens from anon, authenticated;
revoke all on public.telegram_chat_links from anon, authenticated;
grant all on public.telegram_link_tokens to service_role;
grant all on public.telegram_chat_links to service_role;
