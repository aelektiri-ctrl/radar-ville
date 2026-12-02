-- MARKET RADAR — schéma Supabase (PostgreSQL)
-- Éditions master / public, coffre BYOK (chiffré côté client : le serveur ne voit jamais les clés en clair),
-- audits de villes et entités extraites (prospects, grossistes, sponsors, concurrents).

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'public' check (role in ('master', 'public')),
  plan text not null default 'free' check (plan in ('master_unlimited', 'free', 'pro', 'agency')),
  credits integer not null default 0,
  created_at timestamptz not null default now()
);

-- Profil créé automatiquement à l'inscription. Le premier compte inscrit devient master.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, role, plan)
  values (new.id, new.email,
          case when not exists (select 1 from public.profiles) then 'master' else 'public' end,
          case when not exists (select 1 from public.profiles) then 'master_unlimited' else 'free' end)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create table if not exists public.api_keys_vault (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null,              -- 'vault' = coffre complet chiffré AES-256-GCM côté téléphone
  encrypted_key text not null,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table if not exists public.city_audits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  city_name text not null,
  code_commune text not null,
  departement text not null,
  population integer not null,
  bodacc_risk_ratio numeric(6,2),
  mirrors jsonb,
  dvf jsonb,
  opportunities jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists city_audits_user_idx on public.city_audits (user_id, created_at desc);

create table if not exists public.extracted_entities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  audit_id uuid references public.city_audits(id) on delete set null,
  entity_type text not null check (entity_type in ('prospect', 'grossiste', 'sponsor', 'concurrent')),
  siren text not null default '',
  company_name text not null,
  naf_code text,
  address text,
  director_name text,
  email text,
  status text not null default 'new',
  created_at timestamptz not null default now()
);
create index if not exists extracted_entities_user_idx on public.extracted_entities (user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.api_keys_vault enable row level security;
alter table public.city_audits enable row level security;
alter table public.extracted_entities enable row level security;

-- Lecture de son profil ; le rôle et le plan ne sont modifiables que par le service (pas d'auto-promotion).
drop policy if exists own_profile_read on public.profiles;
create policy own_profile_read on public.profiles for select using ((select auth.uid()) = id);

drop policy if exists own_keys on public.api_keys_vault;
create policy own_keys on public.api_keys_vault for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists own_audits on public.city_audits;
create policy own_audits on public.city_audits for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists own_entities on public.extracted_entities;
create policy own_entities on public.extracted_entities for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
