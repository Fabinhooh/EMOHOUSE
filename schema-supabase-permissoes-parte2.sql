-- EMOHOUSE — Permissões por papel, PARTE 2 de 3 (gavetas das áreas).
-- Rodar depois da parte1. Idempotente; tabela que ainda não existir é
-- pulada (rodar de novo depois de criar a área aplica nela também).
-- Sensível = convidado nem lê (finanças, documentos, saúde, arquivos).
-- Nas demais, convidado lê e usuario+ escreve; apagar a linha da
-- gaveta é moderador+ (apagar item dentro do JSON é só interface).

select public.house_perm_apply('house_state',     false, 3, 'id'); -- Estoque
select public.house_perm_apply('finance_state',   true);
select public.house_perm_apply('documents_state', true);
select public.house_perm_apply('saude_state',     true);
select public.house_perm_apply('arquivos_state',  true);
select public.house_perm_apply('hair_state',      false);
select public.house_perm_apply('home_care_state', false); -- Manutenção
select public.house_perm_apply('providers_state', false);
select public.house_perm_apply('lists_state',     false);
select public.house_perm_apply('casa_state',      false);
select public.house_perm_apply('vida_state',      false);
select public.house_perm_apply('playlist_state',  false);
select public.house_perm_apply('acervo_state',    false);

-- Cronograma é POR USUÁRIO: policy própria, só a própria linha
-- (e sendo membro da casa), para select/insert/update/delete.
do $$
declare pol record;
begin
  if to_regclass('public.schedule_state') is null then return; end if;
  execute 'alter table public.schedule_state enable row level security';
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'schedule_state'
  loop
    execute format('drop policy %I on public.schedule_state',
                   pol.policyname);
  end loop;
  execute $p$create policy perm_own_select on public.schedule_state
    for select using (user_id = auth.uid() and
      public.my_house_role(house_id) is not null)$p$;
  execute $p$create policy perm_own_insert on public.schedule_state
    for insert with check (user_id = auth.uid() and
      public.my_house_role(house_id) is not null)$p$;
  execute $p$create policy perm_own_update on public.schedule_state
    for update using (user_id = auth.uid() and
      public.my_house_role(house_id) is not null)
    with check (user_id = auth.uid() and
      public.my_house_role(house_id) is not null)$p$;
  execute $p$create policy perm_own_delete on public.schedule_state
    for delete using (user_id = auth.uid() and
      public.my_house_role(house_id) is not null)$p$;
  execute 'grant select, insert, update, delete
    on public.schedule_state to authenticated';
end $$;
