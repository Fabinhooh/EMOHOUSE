-- Documentos do EMOHOUSE
-- Mesmo projeto Supabase das outras áreas: mesmos usuários, mesma casa.
-- Cria a gaveta documents_state: fichas, categorias, captura rápida,
-- histórico, lixeira, avisos de vencimento, links externos e
-- metadados dos anexos valem para todos os usuários da casa.
-- Rodar uma vez no painel do Supabase: SQL Editor
-- -> colar tudo -> Run. Enquanto não rodar, a área funciona neste
-- aparelho, guarda anexos localmente e avisa que a sincronização
-- aguarda este SQL.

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

-- Fase 2: anexos foto/PDF em bucket PRIVADO do Supabase Storage.
-- Caminho de cada objeto: <house_id>/<document_id>/<attachment_id>-<nome>
-- Só membros autenticados daquela casa leem, enviam, substituem ou
-- apagam objetos. O app abre/baixa por URL assinada temporária.
-- Este mesmo arquivo continua idempotente: rodar uma vez ativa a
-- gaveta documents_state e o bucket/políticas; rodar de novo não
-- apaga fichas nem arquivos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'emohouse-documentos',
  'emohouse-documentos',
  false,
  26214400,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'image/heic', 'image/heif', 'application/pdf'
  ]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "house members can read document files" on storage.objects;
create policy "house members can read document files"
on storage.objects for select
to authenticated
using (
  bucket_id = 'emohouse-documentos'
  and exists (
    select 1 from public.house_members m
    where m.house_id::text = split_part(storage.objects.name, '/', 1)
      and m.user_id = auth.uid()
  )
);

drop policy if exists "house members can upload document files" on storage.objects;
create policy "house members can upload document files"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'emohouse-documentos'
  and exists (
    select 1 from public.house_members m
    where m.house_id::text = split_part(storage.objects.name, '/', 1)
      and m.user_id = auth.uid()
  )
);

drop policy if exists "house members can update document files" on storage.objects;
create policy "house members can update document files"
on storage.objects for update
to authenticated
using (
  bucket_id = 'emohouse-documentos'
  and exists (
    select 1 from public.house_members m
    where m.house_id::text = split_part(storage.objects.name, '/', 1)
      and m.user_id = auth.uid()
  )
)
with check (
  bucket_id = 'emohouse-documentos'
  and exists (
    select 1 from public.house_members m
    where m.house_id::text = split_part(storage.objects.name, '/', 1)
      and m.user_id = auth.uid()
  )
);

drop policy if exists "house members can delete document files" on storage.objects;
create policy "house members can delete document files"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'emohouse-documentos'
  and exists (
    select 1 from public.house_members m
    where m.house_id::text = split_part(storage.objects.name, '/', 1)
      and m.user_id = auth.uid()
  )
);
