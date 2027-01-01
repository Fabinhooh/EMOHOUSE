-- Hierarquia e permissões da casa EMOHOUSE (desenho de Fábio, 2026-12-19).
-- Rodar UMA vez no Supabase > SQL Editor > Run. Pode rodar de novo sem estragar
-- (idempotente). Requer house_state, house_members, house_invites e
-- house_access_requests já criados.
--
-- Papéis, do maior para o menor:
--   supremo    Fábio e Bruna. Não removem nem rebaixam um ao outro.
--   admin      Dollinho (segundo nível). Só um supremo remove/rebaixa admin.
--   moderador  Gerencia usuários e convidados; não mexe em moderador ou acima.
--   usuario    Usa a casa e adiciona/edita; não gerencia pessoas.
--   convidado  Uso básico; não gerencia pessoas nem convida/aprova ninguém.
--
-- Regras aplicadas NO BANCO (funções abaixo), não só escondendo botão:
--   * ninguém muda o próprio papel nem se promove sozinho;
--   * ninguém promove outra pessoa a supremo (transferência de posto é
--     desenho futuro, ainda não implementado) e supremo não é removido
--     nem rebaixado por ninguém — a casa nunca fica sem supremo;
--   * só se gerencia quem está ABAIXO do seu papel, e só se concede papel
--     abaixo do seu (admin não cria outro admin, moderador não cria
--     moderador);
--   * convite e aprovação de solicitação só por moderador ou acima, e quem
--     entra começa como convidado ou usuário, à escolha de quem aprova;
--   * toda mudança de papel e remoção fica registrada em
--     house_role_history (quem fez, quem sofreu, quando, motivo).
--
-- Antes de rodar: o app continua funcionando como hoje. Depois de rodar,
-- Fábio e Bruna viram supremos e Dollinho admin, pelos e-mails abaixo.

-- ---------- Papel na casa ----------
alter table public.house_members
  add column if not exists role text not null default 'usuario';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'house_members_role_check'
      and conrelid = 'public.house_members'::regclass
  ) then
    alter table public.house_members
      add constraint house_members_role_check
      check (role in ('supremo','admin','moderador','usuario','convidado'));
  end if;
end $$;

-- Papel inicial de quem entra por convite/aprovação.
alter table public.house_invites
  add column if not exists role text not null default 'convidado';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'house_invites_role_check'
      and conrelid = 'public.house_invites'::regclass
  ) then
    alter table public.house_invites
      add constraint house_invites_role_check
      check (role in ('convidado','usuario'));
  end if;
end $$;

-- ---------- Histórico de papéis e remoções ----------
create table if not exists public.house_role_history (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  actor_id uuid references auth.users(id),
  actor_name text,
  target_id uuid,
  target_name text,
  action text not null check (action in ('role_change','remove','join')),
  from_role text,
  to_role text,
  reason text,
  created_at timestamptz not null default now()
);

alter table public.house_role_history enable row level security;

-- ---------- Ajudantes (security definer: leem sem cair na própria RLS) ----------
create or replace function public.house_role_rank(p_role text)
returns integer
language sql
immutable
as $$
  select case p_role
    when 'supremo' then 5
    when 'admin' then 4
    when 'moderador' then 3
    when 'usuario' then 2
    when 'convidado' then 1
    else 0
  end;
$$;

create or replace function public.my_house_role(p_house_id uuid)
returns text
language sql
security definer
set search_path = public
stable
as $$
  select role from public.house_members
  where house_id = p_house_id and user_id = auth.uid();
$$;

-- ---------- RLS ----------
-- Membros enxergam os membros da própria casa (nome, foto e papel).
-- my_house_role é security definer: sem recursão de RLS na própria tabela.
drop policy if exists "members can read house members" on public.house_members;
create policy "members can read house members"
on public.house_members for select
using (public.my_house_role(house_id) is not null);

-- Histórico: só supremo e admin leem. Ninguém escreve direto; só as
-- funções abaixo registram.
drop policy if exists "admins can read role history" on public.house_role_history;
create policy "admins can read role history"
on public.house_role_history for select
using (public.house_role_rank(public.my_house_role(house_id)) >= 4);

grant select on public.house_role_history to authenticated;

-- Papel nunca muda por UPDATE direto: só pelas funções com as regras.
-- Cada um continua podendo editar o próprio nome e foto.
revoke insert, update, delete on public.house_members from anon, authenticated;
grant select on public.house_members to authenticated;
grant update (display_name, avatar_data) on public.house_members to authenticated;

-- Solicitações e convites: só moderador ou acima enxerga/decide.
drop policy if exists "members can read access requests" on public.house_access_requests;
create policy "managers can read access requests"
on public.house_access_requests for select
using (public.house_role_rank(public.my_house_role(house_id)) >= 3);

drop policy if exists "members can read invites" on public.house_invites;
create policy "managers can read invites"
on public.house_invites for select
using (public.house_role_rank(public.my_house_role(house_id)) >= 3);

-- ---------- Mudar papel ----------
create or replace function public.set_house_member_role(
  p_house_id uuid,
  p_target_user uuid,
  p_new_role text,
  p_reason text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_role text;
  v_actor_name text;
  v_target_role text;
  v_target_name text;
begin
  if auth.uid() is null then
    raise exception 'not_logged_in';
  end if;
  if p_target_user = auth.uid() then
    raise exception 'cannot_change_own_role';
  end if;
  if p_new_role not in ('admin','moderador','usuario','convidado') then
    -- 'supremo' fora de propósito: transferência de posto ainda não existe.
    raise exception 'invalid_role';
  end if;

  select role, display_name into v_actor_role, v_actor_name
  from public.house_members
  where house_id = p_house_id and user_id = auth.uid();
  if v_actor_role is null then
    raise exception 'not_a_member';
  end if;

  select role, display_name into v_target_role, v_target_name
  from public.house_members
  where house_id = p_house_id and user_id = p_target_user
  for update;
  if v_target_role is null then
    raise exception 'target_not_a_member';
  end if;
  if v_target_role = 'supremo' then
    raise exception 'cannot_change_supreme';
  end if;
  -- Gerenciar pessoas é de moderador para cima; só gerencia quem está
  -- abaixo, e só concede papel abaixo do seu.
  if public.house_role_rank(v_actor_role) < 3
     or public.house_role_rank(v_actor_role) <= public.house_role_rank(v_target_role)
     or public.house_role_rank(v_actor_role) <= public.house_role_rank(p_new_role) then
    raise exception 'not_allowed_for_role';
  end if;
  if v_target_role = p_new_role then
    return p_new_role;
  end if;

  update public.house_members
  set role = p_new_role
  where house_id = p_house_id and user_id = p_target_user;

  insert into public.house_role_history
    (house_id, actor_id, actor_name, target_id, target_name,
     action, from_role, to_role, reason)
  values
    (p_house_id, auth.uid(), v_actor_name, p_target_user, v_target_name,
     'role_change', v_target_role, p_new_role, nullif(trim(p_reason), ''));

  return p_new_role;
end;
$$;

-- ---------- Remover da casa ----------
create or replace function public.remove_house_member(
  p_house_id uuid,
  p_target_user uuid,
  p_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_role text;
  v_actor_name text;
  v_target_role text;
  v_target_name text;
begin
  if auth.uid() is null then
    raise exception 'not_logged_in';
  end if;
  if p_target_user = auth.uid() then
    raise exception 'cannot_remove_self';
  end if;

  select role, display_name into v_actor_role, v_actor_name
  from public.house_members
  where house_id = p_house_id and user_id = auth.uid();
  if v_actor_role is null then
    raise exception 'not_a_member';
  end if;

  select role, display_name into v_target_role, v_target_name
  from public.house_members
  where house_id = p_house_id and user_id = p_target_user
  for update;
  if v_target_role is null then
    raise exception 'target_not_a_member';
  end if;
  if v_target_role = 'supremo' then
    raise exception 'cannot_remove_supreme';
  end if;
  -- Remover é de moderador para cima, e só quem está abaixo: admin não
  -- remove admin (só supremo remove o Dollinho), moderador não remove
  -- moderador, usuário não remove convidado.
  if public.house_role_rank(v_actor_role) < 3
     or public.house_role_rank(v_actor_role) <= public.house_role_rank(v_target_role) then
    raise exception 'not_allowed_for_role';
  end if;

  delete from public.house_members
  where house_id = p_house_id and user_id = p_target_user;

  insert into public.house_role_history
    (house_id, actor_id, actor_name, target_id, target_name,
     action, from_role, to_role, reason)
  values
    (p_house_id, auth.uid(), v_actor_name, p_target_user, v_target_name,
     'remove', v_target_role, null, nullif(trim(p_reason), ''));

  return true;
end;
$$;

-- ---------- Convites com papel inicial ----------
-- A versão antiga (só nome) sai para não virar atalho sem regra de papel.
drop function if exists public.create_house_invite(text);

create or replace function public.create_house_invite(
  p_display_name text default null,
  p_role text default 'convidado'
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_house uuid;
  v_role text;
  v_code text;
begin
  if p_role not in ('convidado','usuario') then
    raise exception 'invalid_role';
  end if;

  select house_id, role into v_house, v_role
  from public.house_members
  where user_id = auth.uid()
  limit 1;

  if v_house is null then
    raise exception 'not_a_member';
  end if;
  if public.house_role_rank(v_role) < 3 then
    raise exception 'not_allowed_for_role';
  end if;

  v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));

  insert into public.house_invites (house_id, code, display_name, created_by, role)
  values (v_house, v_code, nullif(trim(p_display_name), ''), auth.uid(), p_role);

  return v_code;
end;
$$;

create or replace function public.redeem_house_invite(p_code text, p_display_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.house_invites%rowtype;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'not_logged_in';
  end if;

  select * into v_invite
  from public.house_invites
  where code = upper(trim(p_code))
    and used_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'invalid_invite';
  end if;

  v_name := coalesce(nullif(trim(p_display_name), ''), v_invite.display_name, 'Nova pessoa');

  -- Quem já é da casa NÃO muda de papel resgatando convite (nada de se
  -- promover sozinho); só o nome acompanha.
  insert into public.house_members (house_id, user_id, display_name, role)
  values (v_invite.house_id, auth.uid(), v_name, v_invite.role)
  on conflict (house_id, user_id) do update
    set display_name = excluded.display_name;

  update public.house_invites
  set used_by = auth.uid(), used_at = now()
  where id = v_invite.id;

  insert into public.house_role_history
    (house_id, actor_id, actor_name, target_id, target_name,
     action, from_role, to_role, reason)
  values
    (v_invite.house_id, v_invite.created_by, null, auth.uid(), v_name,
     'join', null, v_invite.role, 'Entrou por convite');

  return v_invite.house_id;
end;
$$;

-- ---------- Solicitações com papel inicial ----------
drop function if exists public.decide_house_access_request(uuid, boolean);

create or replace function public.decide_house_access_request(
  p_request_id uuid,
  p_approve boolean,
  p_role text default 'convidado'
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.house_access_requests%rowtype;
  v_actor_role text;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'not_logged_in';
  end if;
  if p_approve and p_role not in ('convidado','usuario') then
    raise exception 'invalid_role';
  end if;

  select * into v_request
  from public.house_access_requests
  where id = p_request_id and status = 'pending'
  for update;

  if not found then
    raise exception 'request_not_pending';
  end if;

  select role into v_actor_role
  from public.house_members
  where house_id = v_request.house_id and user_id = auth.uid();
  if v_actor_role is null then
    raise exception 'not_a_member';
  end if;
  if public.house_role_rank(v_actor_role) < 3 then
    raise exception 'not_allowed_for_role';
  end if;

  if p_approve then
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text || v_request.id::text), 1, 8));
    insert into public.house_invites (house_id, code, display_name, created_by, role)
    values (v_request.house_id, v_code, v_request.display_name, auth.uid(), p_role);

    update public.house_access_requests
    set status = 'approved', invite_code = v_code,
        decided_by = auth.uid(), decided_at = now()
    where id = v_request.id;

    return v_code;
  else
    update public.house_access_requests
    set status = 'rejected', invite_code = null,
        decided_by = auth.uid(), decided_at = now()
    where id = v_request.id;

    return '';
  end if;
end;
$$;

revoke all on function public.house_role_rank(text) from public;
revoke all on function public.my_house_role(uuid) from public;
revoke all on function public.set_house_member_role(uuid, uuid, text, text) from public;
revoke all on function public.remove_house_member(uuid, uuid, text) from public;
revoke all on function public.create_house_invite(text, text) from public;
revoke all on function public.redeem_house_invite(text, text) from public;
revoke all on function public.decide_house_access_request(uuid, boolean, text) from public;
grant execute on function public.house_role_rank(text) to authenticated;
grant execute on function public.my_house_role(uuid) to authenticated;
grant execute on function public.set_house_member_role(uuid, uuid, text, text) to authenticated;
grant execute on function public.remove_house_member(uuid, uuid, text) to authenticated;
grant execute on function public.create_house_invite(text, text) to authenticated;
grant execute on function public.redeem_house_invite(text, text) to authenticated;
grant execute on function public.decide_house_access_request(uuid, boolean, text) to authenticated;

-- ---------- Papéis iniciais da casa ----------
update public.house_members m
set role = 'supremo'
from auth.users u
where u.id = m.user_id
  and lower(u.email) in ('fbossebastian@gmail.com', 'bruna.coi@hotmail.com.br');

update public.house_members m
set role = 'admin'
from auth.users u
where u.id = m.user_id
  and lower(u.email) = 'dollinho@emohouse.local';

-- Trava de segurança: se os dois supremos não forem encontrados, nada é
-- aplicado e o app segue como hoje — melhor falhar alto que travar a casa
-- sem supremo.
do $$
declare
  v_supremos integer;
begin
  select count(*) into v_supremos
  from public.house_members m
  join auth.users u on u.id = m.user_id
  where m.role = 'supremo'
    and lower(u.email) in ('fbossebastian@gmail.com', 'bruna.coi@hotmail.com.br');
  if v_supremos < 2 then
    raise exception 'supremos_nao_encontrados: confira os e-mails de Fábio e Bruna na casa antes de rodar de novo';
  end if;
end $$;
