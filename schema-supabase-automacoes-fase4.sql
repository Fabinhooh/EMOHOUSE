-- EMOHOUSE Automações — fase 4 (gatilhos de clima e de sensor)
-- Rode uma vez no SQL Editor do Supabase. É idempotente: rodar de novo
-- não apaga nada e não dá erro.
--
-- Sem este SQL o app continua funcionando nas fases 1–3 e a
-- configuração do clima fica guardada neste aparelho, mas:
--   * o gatilho de clima não avalia no servidor (sem cache/config);
--   * o sensor não consegue enviar leitura (sem tabela de segredos);
--   * o histórico não aceita as origens "clima"/"sensor".
-- Nada de segredo em texto nas tabelas legíveis: chave de provedor,
-- endereço de site personalizado, chave do sensor (só o resumo/hash) e
-- endereço de polling moram em automation_phase4_secrets, que ninguém
-- acessa pelo navegador — só a Edge Function, como o cofre de webhooks.

-- ---------------------------------------------------------------------
-- Configuração do clima da casa (parte visível) + última leitura/cache.
-- config: {provider, city_name, latitude, longitude, custom_sites:[
--   {id, name, paths:{temperatura, umidade, chuva_mm,
--   chuva_probabilidade}}], configured}
-- O endereço do site personalizado NÃO fica aqui (pode conter chave):
-- ele vai para automation_phase4_secrets.
-- ---------------------------------------------------------------------
create table if not exists public.automation_weather_config (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  config jsonb not null default '{}'::jsonb,
  last_reading jsonb,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Estado de cada gatilho (folga/armado, confirmações seguidas, último
-- disparo, última leitura avaliada). Quem escreve é só o servidor;
-- membros da casa podem ler para a tela mostrar o andamento.
-- ---------------------------------------------------------------------
create table if not exists public.automation_trigger_state (
  routine_id uuid primary key
    references public.automation_routines(id) on delete cascade,
  house_id uuid not null references public.house_state(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists automation_trigger_state_house_idx
  on public.automation_trigger_state (house_id);

-- ---------------------------------------------------------------------
-- SEGREDOS da fase 4. RLS ligado e NENHUMA policy: pelo navegador
-- ninguém lê nem grava, nem mesmo logado. Só a Edge Function.
-- kind: 'weather_api_key'    ref_id = provedor (openweather/weatherapi)
--       'weather_custom_url' ref_id = id do site personalizado
--       'sensor_token_hash'  ref_id = id do dispositivo (só o hash
--                            SHA-256 da chave mostrada uma única vez)
--       'sensor_poll'        ref_id = id do dispositivo; secret é JSON
--                            {url, reading_type, path} do polling
-- ---------------------------------------------------------------------
create table if not exists public.automation_phase4_secrets (
  house_id uuid not null references public.house_state(id) on delete cascade,
  kind text not null check (kind in ('weather_api_key',
    'weather_custom_url', 'sensor_token_hash', 'sensor_poll')),
  ref_id text not null,
  secret text not null,
  updated_at timestamptz not null default now(),
  primary key (house_id, kind, ref_id)
);

-- Dispositivo exibidor com chave de ingestão ativa (só o selo; a chave
-- em si nunca fica aqui).
alter table public.automation_devices
  add column if not exists ingest_enabled boolean not null default false;

-- Histórico aceita as origens dos gatilhos.
alter table public.automation_history
  drop constraint if exists automation_history_origin_check;
alter table public.automation_history
  add constraint automation_history_origin_check
    check (origin in ('manual', 'cena', 'rotina', 'teste', 'voz',
                      'clima', 'sensor'));

-- ---------------------------------------------------------------------
-- Segurança (RLS) e permissões
-- ---------------------------------------------------------------------
alter table public.automation_weather_config enable row level security;
alter table public.automation_trigger_state enable row level security;
alter table public.automation_phase4_secrets enable row level security;

drop policy if exists "members can manage automation weather config"
  on public.automation_weather_config;
create policy "members can manage automation weather config"
on public.automation_weather_config for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_weather_config.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_weather_config.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can read automation trigger state"
  on public.automation_trigger_state;
create policy "members can read automation trigger state"
on public.automation_trigger_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_trigger_state.house_id
      and m.user_id = auth.uid()
  )
);

revoke all on public.automation_weather_config from anon;
revoke all on public.automation_trigger_state from anon;
grant select, insert, update, delete
  on public.automation_weather_config to authenticated;
grant select on public.automation_trigger_state to authenticated;
grant all on public.automation_weather_config to service_role;
grant all on public.automation_trigger_state to service_role;

-- Segredos da fase 4: ninguém pelo navegador.
revoke all on public.automation_phase4_secrets from public;
revoke all on public.automation_phase4_secrets from anon;
revoke all on public.automation_phase4_secrets from authenticated;
grant all on public.automation_phase4_secrets to service_role;
