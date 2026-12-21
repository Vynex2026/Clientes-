-- Central de Implantacoes - schema inicial Supabase
-- Execute no SQL Editor do projeto Supabase.
-- Todos os registros de trabalho sao compartilhados entre usuarios autenticados.
-- O primeiro administrador deve ser promovido manualmente conforme instrucoes fora deste script.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null,
  role text not null default 'Suporte' check (role in ('Administrador','Suporte')),
  blocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id text primary key,
  name text not null,
  stage text not null default 'Novo cliente',
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  due_date date,
  assignees text[] not null default '{}',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ideas (
  id text primary key,
  title text not null,
  status text not null default 'Nova',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.agenda_events (
  id text primary key,
  client_id text references public.clients(id) on delete set null,
  event_date date not null,
  event_time time,
  owner_email text,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  actor_email text not null default '',
  action text not null,
  details text not null default '',
  entity_type text not null default '',
  entity_id text,
  created_at timestamptz not null default now()
);

create index if not exists clients_stage_idx on public.clients(stage);
create index if not exists clients_updated_at_idx on public.clients(updated_at desc);
create index if not exists agenda_events_date_idx on public.agenda_events(event_date);
create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
drop trigger if exists clients_set_updated_at on public.clients;
create trigger clients_set_updated_at before update on public.clients
for each row execute function public.set_updated_at();
drop trigger if exists ideas_set_updated_at on public.ideas;
create trigger ideas_set_updated_at before update on public.ideas
for each row execute function public.set_updated_at();
drop trigger if exists agenda_events_set_updated_at on public.agenda_events;
create trigger agenda_events_set_updated_at before update on public.agenda_events
for each row execute function public.set_updated_at();

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'Administrador' and blocked = false
  );
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and blocked = false
  );
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)),
    coalesce(new.email,''),
    'Suporte'
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.ideas enable row level security;
alter table public.agenda_events enable row level security;
alter table public.audit_logs enable row level security;

-- Perfis: usuarios autenticados podem consultar a equipe; cada um edita apenas o proprio perfil.
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
for select to authenticated using (
  public.is_active_user()
);
drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
for update to authenticated using (id = auth.uid() or public.is_admin())
with check (
  (id = auth.uid()) or public.is_admin()
);
drop policy if exists "profiles_insert_admin" on public.profiles;
create policy "profiles_insert_admin" on public.profiles
for insert to authenticated with check (public.is_admin());

-- Dados operacionais: qualquer membro ativo autenticado pode trabalhar nos mesmos registros.
drop policy if exists "clients_select_active" on public.clients;
create policy "clients_select_active" on public.clients for select to authenticated
using (public.is_active_user());
drop policy if exists "clients_insert_active" on public.clients;
create policy "clients_insert_active" on public.clients for insert to authenticated
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "clients_update_active" on public.clients;
create policy "clients_update_active" on public.clients for update to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "clients_delete_admin" on public.clients;
create policy "clients_delete_admin" on public.clients for delete to authenticated using (public.is_admin());

drop policy if exists "ideas_select_active" on public.ideas;
create policy "ideas_select_active" on public.ideas for select to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "ideas_insert_active" on public.ideas;
create policy "ideas_insert_active" on public.ideas for insert to authenticated
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "ideas_update_active" on public.ideas;
create policy "ideas_update_active" on public.ideas for update to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "ideas_delete_admin" on public.ideas;
create policy "ideas_delete_admin" on public.ideas for delete to authenticated using (public.is_admin());

drop policy if exists "agenda_select_active" on public.agenda_events;
create policy "agenda_select_active" on public.agenda_events for select to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "agenda_insert_active" on public.agenda_events;
create policy "agenda_insert_active" on public.agenda_events for insert to authenticated
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "agenda_update_active" on public.agenda_events;
create policy "agenda_update_active" on public.agenda_events for update to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "agenda_delete_admin" on public.agenda_events;
create policy "agenda_delete_admin" on public.agenda_events for delete to authenticated using (public.is_admin());

-- Auditoria: equipe pode consultar e inserir; nao pode alterar nem apagar historico.
drop policy if exists "audit_select_active" on public.audit_logs;
create policy "audit_select_active" on public.audit_logs for select to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false));
drop policy if exists "audit_insert_active" on public.audit_logs;
create policy "audit_insert_active" on public.audit_logs for insert to authenticated
with check (
  actor_id = auth.uid()
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked = false)
);

-- Habilita atualizacoes em tempo real para as telas compartilhadas.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'clients'
  ) then alter publication supabase_realtime add table public.clients; end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ideas'
  ) then alter publication supabase_realtime add table public.ideas; end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'agenda_events'
  ) then alter publication supabase_realtime add table public.agenda_events; end if;
end $$;

-- IMPORTANTE: nao existe usuario administrador inicial automaticamente.
-- Crie o primeiro usuario em Authentication > Users e depois execute:
-- update public.profiles set role = 'Administrador' where email = 'SEU_EMAIL';
