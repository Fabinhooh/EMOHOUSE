-- Documentos do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta documents_state: fichas, categorias, captura rápida,
-- histórico, lixeira e avisos de vencimento valem para todos os
-- usuários da casa. Rodar uma vez no painel do Supabase: SQL Editor
-- -> colar tudo -> Run. Enquanto não rodar, a área funciona neste
-- aparelho e avisa que a sincronização aguarda este SQL.

create table if not exists public.documents_state (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.documents_state enable row level security;

drop policy if exists "members can read documents" on public.documents_state;
create policy "members can read documents"
on public.documents_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = documents_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can update documents" on public.documents_state;
create policy "members can update documents"
on public.documents_state for update
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = documents_state.house_id
      and m.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = documents_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can insert documents" on public.documents_state;
create policy "members can insert documents"
on public.documents_state for insert
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = documents_state.house_id
      and m.user_id = auth.uid()
  )
);

grant select, insert, update on public.documents_state to authenticated;

insert into public.documents_state (house_id)
select id from public.house_state where name = 'EMOHOUSE'
on conflict (house_id) do nothing;
