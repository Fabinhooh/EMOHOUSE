-- EMOHOUSE Automações — fase 3 (histórico de alterações de cadastro)
-- Rode uma vez no SQL Editor do Supabase. É idempotente: rodar de novo
-- não apaga nada e não dá erro. Sem este SQL o app continua funcionando
-- (as alterações ficam guardadas no aparelho e sobem sozinhas depois),
-- mas o histórico de alterações não sincroniza entre aparelhos.
-- O endereço do webhook NUNCA entra nesta tabela: no máximo o detalhe
-- diz "endereço atualizado".

create table if not exists public.automation_change_history (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  entity_kind text not null
    check (entity_kind in ('rooms', 'devices', 'commands', 'scenes',
                           'routines', 'backup', 'dados')),
  entity_id uuid,
  entity_name text,
  action text not null
    check (action in ('criou', 'editou', 'apagou', 'duplicou',
                      'importou', 'zerou', 'exportou')),
  actor_name text,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists automation_change_history_house_created_idx
  on public.automation_change_history (house_id, created_at desc);

alter table public.automation_change_history enable row level security;

drop policy if exists "members can manage automation change history"
  on public.automation_change_history;
create policy "members can manage automation change history"
on public.automation_change_history for all
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_change_history.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = automation_change_history.house_id
      and m.user_id = auth.uid()
  )
);

revoke all on public.automation_change_history from anon;
grant select, insert, update, delete
  on public.automation_change_history to authenticated;
grant all on public.automation_change_history to service_role;
