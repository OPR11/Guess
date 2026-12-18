alter table public.games add column if not exists mode text not null default 'turn' check (mode in ('turn', 'free'));
