-- Arquivos do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta arquivos_state: fichas de arquivos gerais (nome, categoria, dono, etiquetas,
-- data, link externo, miniatura e metadados do anexo) valem para
-- todos os usuários da casa.
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.
-- Enquanto não rodar, a área funciona neste aparelho e avisa que a
-- sincronização aguarda este SQL.
-- Anexo foto/PDF reaproveita o bucket privado emohouse-documentos
-- (criado pelo SQL de Documentos), no caminho
-- <house_id>/arquivos-<ficha>/<anexo>-<nome>: as políticas de lá
-- já valem, então nenhum bucket novo é criado aqui. Sem o bucket,
-- o anexo fica neste aparelho e a ficha avisa com honestidade.
-- Área sensível: convidado não lê nem escreve nesta gaveta.
-- A coluna role é criada aqui se a hierarquia ainda não
-- rodou, para valer em qualquer ordem de execução.

alter table public.house_members
  add column if not exists role text not null default 'usuario';

create table if not exists public.arquivos_state (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.arquivos_state enable row level security;
drop policy if exists "members can read arquivos" on public.arquivos_state;
create policy "members can read arquivos"
on public.arquivos_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = arquivos_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

drop policy if exists "members can update arquivos" on public.arquivos_state;
create policy "members can update arquivos"
on public.arquivos_state for update
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = arquivos_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = arquivos_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

drop policy if exists "members can insert arquivos" on public.arquivos_state;
create policy "members can insert arquivos"
on public.arquivos_state for insert
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = arquivos_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

grant select, insert, update on public.arquivos_state to authenticated;

insert into public.arquivos_state (house_id)
select id from public.house_state where name = 'EMOHOUSE'
on conflict (house_id) do nothing;
