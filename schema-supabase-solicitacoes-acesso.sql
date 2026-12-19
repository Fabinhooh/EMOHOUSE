-- Solicitações de acesso à casa EMOHOUSE.
-- Rodar uma vez no Supabase > SQL Editor > Run.
-- Requer house_state, house_members e house_invites já criados.
-- A solicitação NÃO libera acesso sozinha: um membro aprova nos Ajustes do hub,
-- a aprovação gera um convite de uso único e a pessoa resgata esse convite
-- ao criar a conta (ou já logada). O código de acompanhamento só é mostrado
-- uma vez, no aparelho de quem pediu; no banco fica apenas o resumo dele.

create table if not exists public.house_access_requests (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.house_state(id) on delete cascade,
  display_name text not null,
  email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','claimed')),
  tracking_hash text not null,
  invite_code text,
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz
);

create unique index if not exists house_access_requests_pending_email
  on public.house_access_requests (house_id, lower(email))
  where status = 'pending';

alter table public.house_access_requests enable row level security;

drop policy if exists "members can read access requests" on public.house_access_requests;
create policy "members can read access requests"
on public.house_access_requests for select
using (exists (
  select 1 from public.house_members m
  where m.house_id = house_access_requests.house_id
    and m.user_id = auth.uid()
));

grant select on public.house_access_requests to authenticated;

create or replace function public.request_house_access(p_display_name text, p_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_house uuid;
  v_name text := nullif(trim(p_display_name), '');
  v_email text := lower(nullif(trim(p_email), ''));
  v_token text;
begin
  if v_name is null or v_email is null
     or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_request';
  end if;

  select id into v_house from public.house_state where name = 'EMOHOUSE' limit 1;
  if v_house is null then
    raise exception 'house_not_found';
  end if;

  -- Já existe pedido pendente para este e-mail: não duplica nem revela estado.
  if exists (
    select 1 from public.house_access_requests
    where house_id = v_house and lower(email) = v_email and status = 'pending'
  ) then
    return '';
  end if;

  v_token := upper(substr(md5(random()::text || clock_timestamp()::text || v_email), 1, 16));

  insert into public.house_access_requests
    (house_id, display_name, email, tracking_hash)
  values
    (v_house, v_name, v_email, md5(v_token));

  return v_token;
end;
$$;

create or replace function public.check_house_access_request(p_email text, p_tracking_code text)
returns table (status text, invite_code text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select r.status,
         case when r.status = 'approved' then r.invite_code else null end
  from public.house_access_requests r
  join public.house_state h on h.id = r.house_id and h.name = 'EMOHOUSE'
  where lower(r.email) = lower(trim(p_email))
    and r.tracking_hash = md5(upper(trim(p_tracking_code)))
  order by r.created_at desc
  limit 1;
end;
$$;

create or replace function public.decide_house_access_request(p_request_id uuid, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.house_access_requests%rowtype;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'not_logged_in';
  end if;

  select * into v_request
  from public.house_access_requests
  where id = p_request_id and status = 'pending'
  for update;

  if not found then
    raise exception 'request_not_pending';
  end if;

  if not exists (
    select 1 from public.house_members m
    where m.house_id = v_request.house_id and m.user_id = auth.uid()
  ) then
    raise exception 'not_a_member';
  end if;

  if p_approve then
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text || v_request.id::text), 1, 8));
    insert into public.house_invites (house_id, code, display_name, created_by)
    values (v_request.house_id, v_code, v_request.display_name, auth.uid());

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

revoke all on function public.request_house_access(text, text) from public;
revoke all on function public.check_house_access_request(text, text) from public;
revoke all on function public.decide_house_access_request(uuid, boolean) from public;
grant execute on function public.request_house_access(text, text) to anon, authenticated;
grant execute on function public.check_house_access_request(text, text) to anon, authenticated;
grant execute on function public.decide_house_access_request(uuid, boolean) to authenticated;
