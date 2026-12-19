-- Calendário do Cabelo da Bruna do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta hair_state: o calendário é geral, vale para todos os
-- usuários da casa (observações, seleções e configuração do intervalo).
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.

create table if not exists public.hair_state (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.hair_state enable row level security;

drop policy if exists "members can read hair" on public.hair_state;
create policy "members can read hair"
on public.hair_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = hair_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can update hair" on public.hair_state;
create policy "members can update hair"
on public.hair_state for update
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = hair_state.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = hair_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can insert hair" on public.hair_state;
create policy "members can insert hair"
on public.hair_state for insert
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = hair_state.house_id
      and m.user_id = auth.uid()
  )
);

grant select, insert, update on public.hair_state to authenticated;

insert into public.hair_state (house_id)
select id from public.house_state where name = 'EMOHOUSE'
on conflict (house_id) do nothing;
