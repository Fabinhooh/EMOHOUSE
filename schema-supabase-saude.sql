-- Saúde do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta saude_state: perfis de pessoas e pets, registros
-- (consultas, exames, vacinas, remédios, medidas, sintomas e
-- observações) e saúde leve valem para todos os usuários da casa.
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.
-- Enquanto não rodar, a área funciona neste aparelho e avisa que a
-- sincronização aguarda este SQL.
-- Área sensível: convidado não lê nem escreve nesta gaveta.
-- A coluna role é criada aqui se a hierarquia ainda não
-- rodou, para valer em qualquer ordem de execução.

alter table public.house_members
  add column if not exists role text not null default 'usuario';

create table if not exists public.saude_state (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.saude_state enable row level security;
drop policy if exists "members can read saude" on public.saude_state;
create policy "members can read saude"
on public.saude_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = saude_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

drop policy if exists "members can update saude" on public.saude_state;
create policy "members can update saude"
on public.saude_state for update
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = saude_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = saude_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

drop policy if exists "members can insert saude" on public.saude_state;
create policy "members can insert saude"
on public.saude_state for insert
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = saude_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

grant select, insert, update on public.saude_state to authenticated;

insert into public.saude_state (house_id)
select id from public.house_state where name = 'EMOHOUSE'
on conflict (house_id) do nothing;
