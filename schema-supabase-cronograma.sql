-- Cronograma do Fábio do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta schedule_state POR USUÁRIO: cada pessoa da casa tem o
-- seu próprio Cronograma (histórico, notas, tarefas extras e lembretes),
-- sincronizado entre os aparelhos dela. Ninguém vê o do outro.
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.

create table if not exists public.schedule_state (
  house_id uuid not null references public.house_state(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (house_id, user_id)
);

alter table public.schedule_state enable row level security;

drop policy if exists "own schedule read" on public.schedule_state;
create policy "own schedule read"
on public.schedule_state for select
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.house_members m
    where m.house_id = schedule_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "own schedule update" on public.schedule_state;
create policy "own schedule update"
on public.schedule_state for update
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.house_members m
    where m.house_id = schedule_state.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.house_members m
    where m.house_id = schedule_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "own schedule insert" on public.schedule_state;
create policy "own schedule insert"
on public.schedule_state for insert
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.house_members m
    where m.house_id = schedule_state.house_id
      and m.user_id = auth.uid()
  )
);

grant select, insert, update on public.schedule_state to authenticated;
