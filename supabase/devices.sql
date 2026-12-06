-- Logowanie na kolejnym telefonie (dodane 6.12.2026).
-- Token w bazie jest zahaszowany, więc nie da się go odzyskać. Zamiast tego członek
-- (albo admin dla członka) tworzy jednorazowy link ważny 24 h; nowe urządzenie dostaje własny token.
-- Wklej w Supabase: SQL Editor -> New query -> Run (po schema.sql).

create table if not exists public.devices (
  token_hash text primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.login_codes (
  code_hash text primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.devices enable row level security;
alter table public.login_codes enable row level security;
revoke all on public.devices, public.login_codes from anon, authenticated;

-- token z głównego urządzenia albo z kolejnego
create or replace function public._member(p_token text, p_need_approved boolean default true)
returns public.members language plpgsql security definer set search_path = public as $$
declare m public.members; h text := _hash(p_token);
begin
  select * into m from members where token_hash = h;
  if m.id is null then
    select x.* into m from members x join devices d on d.member_id = x.id where d.token_hash = h;
  end if;
  if m.id is null then raise exception 'NIEZNANY_CZLONEK'; end if;
  if p_need_approved and m.status <> 'approved' then raise exception 'NIEZATWIERDZONY'; end if;
  update members set last_seen = now() where id = m.id;
  return m;
end $$;

create or replace function public._new_login_code(p_member uuid)
returns text language plpgsql security definer set search_path = public as $$
declare code text := substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 24);
begin
  delete from login_codes where member_id = p_member or expires_at < now();
  insert into login_codes (code_hash, member_id, expires_at) values (_hash(code), p_member, now() + interval '24 hours');
  return code;
end $$;

-- link dla siebie (na drugi telefon)
create or replace function public.device_link(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare m public.members;
begin
  m := _member(p_token, false);
  return _new_login_code(m.id);
end $$;

-- link od admina dla członka, który zgubił dostęp
create or replace function public.admin_device_link(p_token text, p_member uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_token);
  if not exists (select 1 from members where id = p_member) then raise exception 'NIEZNANY_CZLONEK'; end if;
  return _new_login_code(p_member);
end $$;

-- nowe urządzenie wymienia jednorazowy kod na własny token
create or replace function public.device_login(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare mid uuid; tok text; m public.members;
begin
  delete from login_codes where code_hash = _hash(btrim(p_code)) and expires_at > now() returning member_id into mid;
  if mid is null then raise exception 'ZLY_LINK'; end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into devices (token_hash, member_id) values (_hash(tok), mid);
  select * into m from members where id = mid;
  return json_build_object('token', tok, 'id', m.id, 'nick', m.nick, 'status', m.status, 'is_admin', m.is_admin);
end $$;

revoke execute on function public._new_login_code(uuid) from public, anon, authenticated;
revoke execute on function public.device_link(text), public.admin_device_link(text, uuid), public.device_login(text) from public;
grant execute on function public.device_link(text), public.admin_device_link(text, uuid), public.device_login(text) to anon, authenticated;
