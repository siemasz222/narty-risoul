-- Osobne zaproszenia (dodane 7.12.2026).
-- Każde „Zaproś osobę” w panelu admina tworzy nowy link dla jednej osoby, ważny 7 dni.
-- Dzięki temu admin nigdy nie wysyła drugi raz linku, który ktoś już wykorzystał.
-- Stary wspólny kod z tabeli settings nadal działa (linki wysłane wcześniej), admin może go unieważnić.
-- Wklej w Supabase: SQL Editor -> New query -> Run (po schema.sql i devices.sql).

create table if not exists public.invites (
  code_hash text primary key,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;

create or replace function public.admin_create_invite(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare m public.members; code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
begin
  m := _admin(p_token);
  delete from invites where expires_at < now() - interval '30 days';
  insert into invites (code_hash, created_by, expires_at) values (_hash(code), m.id, now() + interval '7 days');
  return code;
end $$;

create or replace function public.join_group(p_invite text, p_nick text)
returns json language plpgsql security definer set search_path = public as $$
declare tok text; v_first boolean; v_nick text := btrim(p_nick); new_id uuid; v_code text := btrim(p_invite); inv public.invites;
begin
  if not exists (select 1 from settings s where s.invite_code = v_code) then
    select * into inv from invites where code_hash = _hash(v_code);
    if inv.code_hash is null then raise exception 'ZLY_KOD'; end if;
    if inv.used_at is not null then raise exception 'ZAPROSZENIE_UZYTE'; end if;
    if inv.expires_at < now() then raise exception 'ZAPROSZENIE_STARE'; end if;
  end if;
  if length(v_nick) < 2 or length(v_nick) > 24 then raise exception 'ZLA_KSYWA'; end if;
  if exists (select 1 from members x where lower(x.nick) = lower(v_nick) and x.status <> 'rejected') then
    raise exception 'KSYWA_ZAJETA';
  end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_first := not exists (select 1 from members x where x.status = 'approved');
  insert into members (nick, token_hash, status, is_admin)
  values (v_nick, _hash(tok), case when v_first then 'approved' else 'pending' end, v_first)
  returning id into new_id;
  if inv.code_hash is not null then update invites set used_at = now() where code_hash = inv.code_hash; end if;
  return json_build_object('token', tok, 'id', new_id, 'status', case when v_first then 'approved' else 'pending' end, 'is_admin', v_first);
end $$;

revoke execute on function public.admin_create_invite(text) from public;
grant execute on function public.admin_create_invite(text) to anon, authenticated;
