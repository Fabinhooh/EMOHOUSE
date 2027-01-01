-- Casa do EMOHOUSE (Hoje na casa / busca / caixa de entrada)
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta casa_state: capturas da caixa de entrada, eventos da
-- linha do tempo e registros de backup valem para todos da casa.
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.
-- Enquanto não rodar, a área funciona neste aparelho e avisa que a
-- sincronização aguarda este SQL. Convidado lê, mas não escreve nesta
-- gaveta. Pode rodar em qualquer ordem em relação à hierarquia.

alter table public.house_members
  add column if not exists role text not null default 'usuario';

create table if not exists public.casa_state (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.casa_state enable row level security;

drop policy if exists "members can read casa" on public.casa_state;
create policy "members can read casa"
on public.casa_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = casa_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can update casa" on public.casa_state;
create policy "members can update casa"
on public.casa_state for update
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = casa_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = casa_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

drop policy if exists "members can insert casa" on public.casa_state;
create policy "members can insert casa"
on public.casa_state for insert
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = casa_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

grant select, insert, update on public.casa_state to authenticated;

insert into public.casa_state (house_id)
select id from public.house_state where name = 'EMOHOUSE'
on conflict (house_id) do nothing;
