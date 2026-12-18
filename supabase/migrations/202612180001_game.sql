create table if not exists public.game_players (
  user_id uuid primary key references auth.users(id) on delete cascade,
  slot text not null unique check (slot in ('A','B')),
  nickname text not null check (char_length(nickname) between 1 and 30),
  created_at timestamptz not null default now()
);
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(), category text, turn integer not null default 1,
  asker_id uuid references auth.users(id), stage text not null default 'question' check(stage in ('question','answer')),
  status text not null default 'active' check(status in ('active','finished')),
  winner_id uuid references auth.users(id), created_at timestamptz not null default now(), ended_at timestamptz
);
create unique index if not exists one_active_game on public.games ((status)) where status='active';
create table if not exists public.game_secrets (
  game_id uuid primary key references public.games(id) on delete cascade,
  player_a_identity text not null, player_a_aliases jsonb not null default '[]',
  player_b_identity text not null, player_b_aliases jsonb not null default '[]'
);
create table if not exists public.messages (
  id bigint generated always as identity primary key, game_id uuid not null references public.games(id) on delete cascade,
  sender_id uuid references auth.users(id), kind text not null check(kind in ('question','answer','guess','system')),
  content text not null check(char_length(content) between 1 and 500), turn integer not null, created_at timestamptz not null default now()
);
alter table public.game_players enable row level security;
alter table public.games enable row level security;
alter table public.game_secrets enable row level security;
alter table public.messages enable row level security;
-- All game data is served through the authenticated Edge Function; clients have no table access.
revoke all on public.game_players, public.games, public.game_secrets, public.messages from anon, authenticated;
grant usage on schema public to authenticated;
-- The Edge Function runs as service_role; it needs backend-only table access.
grant usage on schema public to service_role;
grant all privileges on public.game_players, public.games, public.game_secrets, public.messages to service_role;
grant usage, select on all sequences in schema public to service_role;
alter publication supabase_realtime add table public.games, public.messages;
