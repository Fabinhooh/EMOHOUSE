-- Playlist do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta playlist_state: playlists e músicas (artista, título, estado e link) valem
-- para todos os usuários da casa. Nenhum áudio é guardado aqui.
-- Rodar uma vez no painel do Supabase: SQL Editor -> colar tudo -> Run.
-- Enquanto não rodar, a área funciona neste aparelho e avisa que a
-- sincronização aguarda este SQL.
-- Hierarquia: convidado lê, mas não escreve nesta gaveta.
-- A coluna role é criada aqui se a hierarquia ainda não
-- rodou, para valer em qualquer ordem de execução.

alter table public.house_members
  add column if not exists role text not null default 'usuario';

create table if not exists public.playlist_state (
  house_id uuid primary key references public.house_state(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.playlist_state enable row level security;
drop policy if exists "members can read playlists" on public.playlist_state;
create policy "members can read playlists"
on public.playlist_state for select
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = playlist_state.house_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "members can update playlists" on public.playlist_state;
create policy "members can update playlists"
on public.playlist_state for update
using (
  exists (
    select 1 from public.house_members m
    where m.house_id = playlist_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
)
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = playlist_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

drop policy if exists "members can insert playlists" on public.playlist_state;
create policy "members can insert playlists"
on public.playlist_state for insert
with check (
  exists (
    select 1 from public.house_members m
    where m.house_id = playlist_state.house_id
      and m.user_id = auth.uid()
      and coalesce(m.role, 'usuario') <> 'convidado'
  )
);

grant select, insert, update on public.playlist_state to authenticated;

insert into public.playlist_state (house_id)
select id from public.house_state where name = 'EMOHOUSE'
on conflict (house_id) do nothing;
