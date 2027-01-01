-- EMOHOUSE — Permissões por papel, PARTE 1 de 3.
-- Ordem: rodar parte1, parte2 e parte3 nesta ordem, no SQL Editor do
-- Supabase. Pode rodar de novo (idempotente) e antes/depois dos SQLs
-- das áreas novas: só mexe em tabela que já existir.
-- Recomendado rodar depois da hierarquia (que marca supremo/admin);
-- sem ela, membros antigos entram como 'usuario'.
-- Hierarquia: supremo(5) > admin(4) > moderador(3) > usuario(2)
--             > convidado(1, somente leitura; sem áreas sensíveis).

-- Coluna de papel (se a hierarquia ainda não rodou).
do $$
begin
  if to_regclass('public.house_members') is not null then
    execute 'alter table public.house_members
      add column if not exists role text not null default ''usuario''';
  end if;
end $$;

-- Ajudantes (iguais aos da hierarquia; security definer evita recursão
-- de RLS ao ler o próprio vínculo).
create or replace function public.house_role_rank(p_role text)
returns integer language sql immutable as $$
  select case p_role
    when 'supremo' then 5 when 'admin' then 4 when 'moderador' then 3
    when 'usuario' then 2 when 'convidado' then 1 else 0 end;
$$;

create or replace function public.my_house_role(p_house_id uuid)
returns text language sql security definer
set search_path = public stable as $$
  select role from public.house_members
  where house_id = p_house_id and user_id = auth.uid();
$$;

-- Aplica o padrão de permissões numa gaveta/tabela da casa:
--   select: membro (sensível exige usuario+; normal aceita convidado)
--   insert/update: usuario+   delete: p_delete_rank (padrão moderador+)
-- Apaga TODAS as policies atuais da tabela e cria as perm_*.
-- p_house_col: 'house_id' (padrão) ou 'id' (house_state).
create or replace function public.house_perm_apply(
  p_table text, p_sensitive boolean,
  p_delete_rank integer default 3, p_house_col text default 'house_id')
returns void language plpgsql as $$
declare
  pol record;
  sel_rank integer := case when p_sensitive then 2 else 1 end;
  expr text := 'public.house_role_rank(public.my_house_role(%I)) >= %s';
begin
  if to_regclass('public.' || p_table) is null then return; end if;
  execute format('alter table public.%I enable row level security', p_table);
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = p_table loop
    execute format('drop policy %I on public.%I', pol.policyname, p_table);
  end loop;
  execute format('create policy perm_select on public.%I for select '
    'using (' || expr || ')', p_table, p_house_col, sel_rank);
  execute format('create policy perm_insert on public.%I for insert '
    'with check (' || expr || ')', p_table, p_house_col, 2);
  execute format('create policy perm_update on public.%I for update '
    'using (' || expr || ') with check (' || expr || ')',
    p_table, p_house_col, 2, p_house_col, 2);
  execute format('create policy perm_delete on public.%I for delete '
    'using (' || expr || ')', p_table, p_house_col, p_delete_rank);
  execute format('grant select, insert, update, delete '
    'on public.%I to authenticated', p_table);
end $$;
