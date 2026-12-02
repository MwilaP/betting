-- AlphaSport AI — Supabase Postgres Schema & Row-Level Security (RLS)
-- Run this in your Supabase Dashboard -> SQL Editor

-- 1. User Profiles (extends auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  phone text not null default '',
  role text not null default 'member',
  odds_format text not null default 'decimal' check (odds_format in ('decimal', 'fractional', 'american')),
  theme text not null default 'light' check (theme in ('dark', 'light')),
  notifications_enabled boolean not null default true,
  favorite_leagues text[] not null default '{}',
  upstream_user_id text,
  accepted_terms_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- Auto-create profile row on Supabase Auth signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone, accepted_terms_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    now()
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Saved Tickets (stores AI-generated & custom slips referencing azazasport match_ids)
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  total_odds numeric(10, 2) not null,
  win_probability integer not null default 50,
  stake numeric(10, 2) not null default 10,
  potential_payout numeric(12, 2) not null,
  status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'push')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

alter table public.tickets enable row level security;

create policy "Users can manage own tickets"
  on public.tickets for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Ticket Legs (snapshot of each upstream match selection)
create table if not exists public.ticket_legs (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  match_id text not null,
  home_team text not null,
  away_team text not null,
  league_name text not null default '',
  match_date text not null default '',
  kickoff_time text not null default '',
  market text not null,
  pick text not null,
  odds numeric(8, 2) not null,
  confidence integer not null default 70,
  outcome text not null default 'pending'
);

alter table public.ticket_legs enable row level security;

create policy "Users can manage own ticket legs"
  on public.ticket_legs for all
  using (
    exists (
      select 1 from public.tickets t
      where t.id = ticket_legs.ticket_id and t.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.tickets t
      where t.id = ticket_legs.ticket_id and t.user_id = auth.uid()
    )
  );

-- 4. Optional Strategy Attribution columns on Ticket Legs (safe idempotent upgrade)
alter table public.ticket_legs add column if not exists source_type text default '';
alter table public.ticket_legs add column if not exists strategy_id text default '';
alter table public.ticket_legs add column if not exists strategy_name text default '';

-- 5. Saved User Betting Strategies
create table if not exists public.user_strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text not null default '',
  objective text not null,
  conditions_json jsonb not null default '[]'::jsonb,
  evaluation_json jsonb not null default '{}'::jsonb,
  is_approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_strategies enable row level security;

create policy "Users can manage own strategies"
  on public.user_strategies for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
