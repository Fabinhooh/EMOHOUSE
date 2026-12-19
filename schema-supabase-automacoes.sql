-- Automações do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria as gavetas das Automações: cômodos, dispositivos, comandos, cenas,
-- rotinas e histórico. Os endereços dos webhooks (que são segredo) ficam
-- numa tabela separada, automation_command_secrets, que NINGUÉM acessa
-- pelo navegador: nem logado. Só a Edge Function emohouse-automacoes,
-- rodando no servidor com a chave de serviço, lê e grava ali.
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.
-- Pode rodar de novo sem apagar nada: tudo aqui é idempotente.

-- ---------------------------------------------------------------------
-- Cômodos (ex.: Sala, Quarto, Cozinha)
-- ---------------------------------------------------------------------
create table if not exists public.automation_rooms (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  name text not null,
  icon text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Dispositivos (ex.: Ar da cozinha/sala). last_* guarda o último comando
-- executado, para a tela mostrar "ligado às 22:10 por Fábio".
-- ---------------------------------------------------------------------
create table if not exists public.automation_devices (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  name text not null,
  icon text,
  category text,
  favorite boolean not null default false,
  sort int not null default 0,
  role text not null default 'acionador'
    check (role in ('acionador', 'exibidor', 'ambos')),
  readings jsonb not null default '[]'::jsonb,
  last_command_name text,
  last_status text,
  last_at timestamptz,
  last_by text,
  created_at timestamptz not null default now()
);

-- Um dispositivo pode estar em mais de um cômodo (o ar da cozinha/sala).
create table if not exists public.automation_device_rooms (
  device_id uuid not null references public.automation_devices(id) on delete cascade,
  room_id uuid not null references public.automation_rooms(id) on delete cascade,
  house_id uuid not null references public.house_state(id) on delete cascade,
  primary key (device_id, room_id)
);

-- ---------------------------------------------------------------------
-- Comandos (ex.: Ligar, Desligar). Aqui fica só a parte visível:
-- nome, método e se já tem endereço secreto salvo (has_secret).
-- O endereço em si NUNCA fica nesta tabela.
-- ---------------------------------------------------------------------
create table if not exists public.automation_commands (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  device_id uuid not null references public.automation_devices(id) on delete cascade,
  name text not null,
  description text,
  icon text,
  method text not null default 'GET' check (method in ('GET', 'POST')),
  favorite boolean not null default false,
  sort int not null default 0,
  has_secret boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- SEGREDOS dos comandos: o endereço do webhook e o corpo (body) do POST.
-- RLS ligado e NENHUMA policy: pelo navegador ninguém lê nem grava,
-- nem mesmo logado como membro da casa. Só a Edge Function, com a
-- chave de serviço (service_role), acessa esta tabela.
-- ---------------------------------------------------------------------
create table if not exists public.automation_command_secrets (
  command_id uuid primary key references public.automation_commands(id) on delete cascade,
  house_id uuid not null references public.house_state(id) on delete cascade,
  url text not null,
  body text,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Cenas: sequência de comandos com intervalo entre um e outro.
-- ---------------------------------------------------------------------
create table if not exists public.automation_scenes (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  name text not null,
  icon text,
  favorite boolean not null default false,
  interval_seconds int not null default 2
    check (interval_seconds >= 0 and interval_seconds <= 600),
  created_at timestamptz not null default now()
);

create table if not exists public.automation_scene_steps (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  scene_id uuid not null references public.automation_scenes(id) on delete cascade,
  command_id uuid not null references public.automation_commands(id) on delete cascade,
  sort int not null default 0
);

-- ---------------------------------------------------------------------
-- Rotinas: executam um comando ou uma cena em horário programado.
-- schedule guarda a regra em JSON:
--   {"kind":"once","start_date":"2026-12-20","time":"22:00"}
--   {"kind":"weekly","days":[1,2,3,4,5],"time":"07:30"}
--   {"kind":"interval","every_hours":6,"start_date":"2026-12-20","time":"08:00"}
--   {"kind":"interval","every_days":2,"start_date":"2026-12-20","time":"08:00"}
-- Campos opcionais: end_date, timezone (padrão America/Sao_Paulo).
-- next_run_at é a próxima execução; quem recalcula depois de cada
-- execução é a Edge Function (ação run_due, chamada pelo cron).
-- ---------------------------------------------------------------------
create table if not exists public.automation_routines (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  name text not null,
  icon text,
  enabled boolean not null default true,
  target_type text not null check (target_type in ('command', 'scene')),
  target_id uuid not null,
  schedule jsonb not null default '{}'::jsonb,
  next_run_at timestamptz,
  last_run_at timestamptz,
  runs_done int not null default 0,
  max_runs int check (max_runs is null or max_runs > 0),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Histórico de execuções. command_id não tem chave estrangeira de
-- propósito: o histórico continua existindo mesmo se o comando for
-- apagado depois (os nomes ficam gravados em texto).
-- ---------------------------------------------------------------------
create table if not exists public.automation_history (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  command_id uuid,
  device_name text,
  command_name text,
  actor_name text,
  origin text not null check (origin in ('manual', 'cena', 'rotina', 'teste', 'voz')),
  success boolean not null default false,
  message text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Índices úteis
-- ---------------------------------------------------------------------
create index if not exists automation_rooms_house_idx
  on public.automation_rooms (house_id, sort);
create index if not exists automation_devices_house_idx
  on public.automation_devices (house_id, sort);
create index if not exists automation_device_rooms_room_idx
  on public.automation_device_rooms (room_id);
create index if not exists automation_device_rooms_house_idx
  on public.automation_device_rooms (house_id);
create index if not exists automation_commands_house_idx
  on public.automation_commands (house_id);
create index if not exists automation_commands_device_idx
  on public.automation_commands (device_id, sort);
create index if not exists automation_scenes_house_idx
  on public.automation_scenes (house_id);
create index if not exists automation_scene_steps_scene_idx
  on public.automation_scene_steps (scene_id, sort);
create index if not exists automation_scene_steps_house_idx
  on public.automation_scene_steps (house_id);
create index if not exists automation_routines_house_idx
  on public.automation_routines (house_id);
-- O cron procura rotinas ligadas vencidas a cada minuto:
create index if not exists automation_routines_due_idx
  on public.automation_routines (next_run_at)
  where enabled;
create index if not exists automation_history_house_created_idx
  on public.automation_history (house_id, created_at desc);

-- ---------------------------------------------------------------------
-- Segurança (RLS): membros da casa podem ver e mexer nas gavetas da
-- própria casa, no mesmo padrão do Cronograma e do Cabelo.
-- A tabela de segredos fica de fora de propósito (ver abaixo).
-- ---------------------------------------------------------------------
alter table public.automation_rooms enable row level security;
alter table public.automation_devices enable row level security;
alter table public.automation_device_rooms enable row level security;
alter table public.automation_commands enable row level security;
alter table public.automation_scenes enable row level security;
alter table public.automation_scene_steps enable row level security;
alter table public.automation_routines enable row level security;
alter table public.automation_history enable row level security;
alter table public.automation_command_secrets enable row level security;

-- Cômodos
drop policy if exists "members can manage automation rooms" on public.automation_rooms;
create policy "members can manage automation rooms"
on public.automation_rooms for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_rooms.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_rooms.house_id
      and m.user_id = auth.uid()
  )
);

-- Dispositivos
drop policy if exists "members can manage automation devices" on public.automation_devices;
create policy "members can manage automation devices"
on public.automation_devices for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_devices.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_devices.house_id
      and m.user_id = auth.uid()
  )
);

-- Dispositivo x cômodo
drop policy if exists "members can manage automation device rooms" on public.automation_device_rooms;
create policy "members can manage automation device rooms"
on public.automation_device_rooms for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_device_rooms.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_device_rooms.house_id
      and m.user_id = auth.uid()
  )
);

-- Comandos (só a parte visível; o endereço secreto não mora aqui)
drop policy if exists "members can manage automation commands" on public.automation_commands;
create policy "members can manage automation commands"
on public.automation_commands for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_commands.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_commands.house_id
      and m.user_id = auth.uid()
  )
);

-- Cenas
drop policy if exists "members can manage automation scenes" on public.automation_scenes;
create policy "members can manage automation scenes"
on public.automation_scenes for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_scenes.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_scenes.house_id
      and m.user_id = auth.uid()
  )
);

-- Passos das cenas
drop policy if exists "members can manage automation scene steps" on public.automation_scene_steps;
create policy "members can manage automation scene steps"
on public.automation_scene_steps for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_scene_steps.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_scene_steps.house_id
      and m.user_id = auth.uid()
  )
);

-- Rotinas
drop policy if exists "members can manage automation routines" on public.automation_routines;
create policy "members can manage automation routines"
on public.automation_routines for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_routines.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_routines.house_id
      and m.user_id = auth.uid()
  )
);

-- Histórico
drop policy if exists "members can manage automation history" on public.automation_history;
create policy "members can manage automation history"
on public.automation_history for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_history.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_history.house_id
      and m.user_id = auth.uid()
  )
);

-- ---------------------------------------------------------------------
-- Permissões das tabelas
-- ---------------------------------------------------------------------
-- Quem está logado (authenticated) usa as gavetas normais; a RLS acima
-- limita cada um à própria casa. Visitante sem login (anon) não acessa.
revoke all on public.automation_rooms from anon;
revoke all on public.automation_devices from anon;
revoke all on public.automation_device_rooms from anon;
revoke all on public.automation_commands from anon;
revoke all on public.automation_scenes from anon;
revoke all on public.automation_scene_steps from anon;
revoke all on public.automation_routines from anon;
revoke all on public.automation_history from anon;

grant select, insert, update, delete on public.automation_rooms to authenticated;
grant select, insert, update, delete on public.automation_devices to authenticated;
grant select, insert, update, delete on public.automation_device_rooms to authenticated;
grant select, insert, update, delete on public.automation_commands to authenticated;
grant select, insert, update, delete on public.automation_scenes to authenticated;
grant select, insert, update, delete on public.automation_scene_steps to authenticated;
grant select, insert, update, delete on public.automation_routines to authenticated;
grant select, insert, update, delete on public.automation_history to authenticated;

-- Segredos: ninguém pelo navegador. Sem policies e sem permissões para
-- anon/authenticated; só a chave de serviço da Edge Function acessa.
revoke all on public.automation_command_secrets from public;
revoke all on public.automation_command_secrets from anon;
revoke all on public.automation_command_secrets from authenticated;
grant all on public.automation_command_secrets to service_role;

-- A Edge Function também atualiza comandos, dispositivos, rotinas e
-- histórico com a chave de serviço.
grant all on public.automation_rooms to service_role;
grant all on public.automation_devices to service_role;
grant all on public.automation_device_rooms to service_role;
grant all on public.automation_commands to service_role;
grant all on public.automation_scenes to service_role;
grant all on public.automation_scene_steps to service_role;
grant all on public.automation_routines to service_role;
grant all on public.automation_history to service_role;
