-- EMOHOUSE — Permissões por papel, PARTE 3 de 3 (automações + anexos).
-- Rodar depois da parte2. Idempotente; tabela inexistente é pulada.
-- Automações: convidado só lê (não executa nem edita); usuario+ edita,
-- inclusive apagar linhas filhas ao editar (delete_rank 2).
-- automation_command_secrets e automation_phase4_secrets NÃO são
-- tocadas (segredos seguem só na edge function).

select public.house_perm_apply('automation_rooms',          false, 2);
select public.house_perm_apply('automation_devices',        false, 2);
select public.house_perm_apply('automation_device_rooms',   false, 2);
select public.house_perm_apply('automation_commands',       false, 2);
select public.house_perm_apply('automation_scenes',         false, 2);
select public.house_perm_apply('automation_scene_steps',    false, 2);
select public.house_perm_apply('automation_routines',       false, 2);
select public.house_perm_apply('automation_history',        false, 2);
select public.house_perm_apply('automation_change_history', false, 2);
select public.house_perm_apply('automation_weather_config', false, 2);
select public.house_perm_apply('automation_trigger_state',  false, 2);

-- Anexos de Documentos (bucket privado emohouse-documentos; caminho
-- <house_id>/<documento>/<arquivo>): ler/enviar/substituir exige
-- usuario+ daquela casa; apagar exige moderador+. Convidado não acessa.
-- Protegido: se storage.objects não estiver acessível neste projeto,
-- avisa e segue sem derrubar o resto.
do $$
declare
  cond text := 'bucket_id = ''emohouse-documentos'' and exists (
    select 1 from public.house_members m
    where m.house_id::text = split_part(storage.objects.name, ''/'', 1)
      and m.user_id = auth.uid()
      and public.house_role_rank(m.role) >= %s)';
  old_name text;
begin
  foreach old_name in array array[
    'house members can read document files',
    'house members can upload document files',
    'house members can update document files',
    'house members can delete document files',
    'perm_doc_select', 'perm_doc_insert',
    'perm_doc_update', 'perm_doc_delete']
  loop
    execute format('drop policy if exists %I on storage.objects', old_name);
  end loop;
  execute format('create policy perm_doc_select on storage.objects '
    'for select to authenticated using (' || cond || ')', 2);
  execute format('create policy perm_doc_insert on storage.objects '
    'for insert to authenticated with check (' || cond || ')', 2);
  execute format('create policy perm_doc_update on storage.objects '
    'for update to authenticated using (' || cond || ') '
    'with check (' || cond || ')', 2, 2);
  execute format('create policy perm_doc_delete on storage.objects '
    'for delete to authenticated using (' || cond || ')', 3);
exception when others then
  raise notice 'permissoes: storage.objects nao ajustado (%).', sqlerrm;
end $$;
