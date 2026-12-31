-- Prestadores de Serviço do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta providers_state: contatos de confiança, indicados e a
-- lista "nunca mais chamar" valem para todos os usuários da casa.
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.
-- Enquanto não rodar, a área funciona neste aparelho e avisa que a
-- sincronização aguarda este SQL.

create table if not exists public.providers_state (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.providers_state enable row level security;
drop policy if exists "members can read providers" on public.providers_state;
create policy "members can read providers"
on public.providers_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = providers_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can update providers" on public.providers_state;
create policy "members can update providers"
on public.providers_state for update
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = providers_state.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = providers_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can insert providers" on public.providers_state;
create policy "members can insert providers"
on public.providers_state for insert
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = providers_state.house_id
      and m.user_id = auth.uid()
  )
);

grant select, insert, update on public.providers_state to authenticated;

insert into public.providers_state (house_id)
select id from public.house_state where name = 'EMOHOUSE'
on conflict (house_id) do nothing;
