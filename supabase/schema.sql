-- Narty Risoul: baza danych grupy.
-- Wklej całość w Supabase: SQL Editor -> New query -> Run.
-- Tabele są zamknięte (RLS bez polityk). Aplikacja korzysta wyłącznie z funkcji poniżej,
-- które sprawdzają token członka i status "zatwierdzony".

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  invite_code text not null
);
insert into public.settings (id, invite_code) values (1, substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)) on conflict (id) do nothing;

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  nick text not null,
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  is_admin boolean not null default false,
  share_until timestamptz,
  created_at timestamptz not null default now(),
  last_seen timestamptz
);
create unique index if not exists members_nick_uq on public.members (lower(nick)) where status <> 'rejected';

create table if not exists public.positions (
  member_id uuid primary key references public.members(id) on delete cascade,
  lat double precision not null,
  lon double precision not null,
  alt double precision,
  acc double precision,
  updated_at timestamptz not null default now()
);

create table if not exists public.meetpoints (
  id bigint generated always as identity primary key,
  title text not null,
  lat double precision not null,
  lon double precision not null,
  meet_at timestamptz,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  member_id uuid references public.members(id) on delete cascade,
  kind text not null default 'chat' check (kind in ('chat','sos','info')),
  body text not null,
  lat double precision,
  lon double precision,
  created_at timestamptz not null default now()
);
create index if not exists messages_created_idx on public.messages (created_at desc);

alter table public.settings enable row level security;
alter table public.members enable row level security;
alter table public.positions enable row level security;
alter table public.meetpoints enable row level security;
alter table public.messages enable row level security;
revoke all on public.settings, public.members, public.positions, public.meetpoints, public.messages from anon, authenticated;

-- ---------- funkcje pomocnicze ----------
create or replace function public._hash(p text) returns text
language sql immutable set search_path = public as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

create or replace function public._member(p_token text, p_need_approved boolean default true)
returns public.members language plpgsql security definer set search_path = public as $$
declare m public.members;
begin
  select * into m from members where token_hash = _hash(p_token);
  if m.id is null then raise exception 'NIEZNANY_CZLONEK'; end if;
  if p_need_approved and m.status <> 'approved' then raise exception 'NIEZATWIERDZONY'; end if;
  update members set last_seen = now() where id = m.id;
  return m;
end $$;

create or replace function public._admin(p_token text)
returns public.members language plpgsql security definer set search_path = public as $$
declare m public.members;
begin
  m := _member(p_token);
  if not m.is_admin then raise exception 'BRAK_UPRAWNIEN'; end if;
  return m;
end $$;

-- ---------- dołączanie ----------
create or replace function public.join_group(p_invite text, p_nick text)
returns json language plpgsql security definer set search_path = public as $$
declare tok text; v_first boolean; v_nick text := btrim(p_nick); new_id uuid;
begin
  if not exists (select 1 from settings s where s.invite_code = btrim(p_invite)) then
    raise exception 'ZLY_KOD';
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
  return json_build_object('token', tok, 'id', new_id, 'status', case when v_first then 'approved' else 'pending' end, 'is_admin', v_first);
end $$;

create or replace function public.whoami(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _member(p_token, false);
  return json_build_object('id', m.id, 'nick', m.nick, 'status', m.status, 'is_admin', m.is_admin, 'share_until', m.share_until);
end $$;

-- ---------- stan grupy (jedno zapytanie co ~20 s) ----------
create or replace function public.group_state(p_token text, p_since timestamptz default now() - interval '2 days')
returns json language plpgsql security definer set search_path = public as $$
declare m members; res json;
begin
  m := _member(p_token);
  select json_build_object(
    'now', now(),
    'me', json_build_object('id', m.id, 'nick', m.nick, 'is_admin', m.is_admin, 'share_until', m.share_until),
    'members', coalesce((select json_agg(json_build_object(
        'id', x.id, 'nick', x.nick, 'is_admin', x.is_admin, 'last_seen', x.last_seen,
        'sharing', x.share_until is not null and x.share_until > now(),
        'pos', case when x.share_until is not null and x.share_until > now() and p.member_id is not null
                    then json_build_object('lat', p.lat, 'lon', p.lon, 'alt', p.alt, 'acc', p.acc, 't', p.updated_at) end
      ) order by lower(x.nick)) from members x left join positions p on p.member_id = x.id where x.status = 'approved'), '[]'),
    'meetpoint', (select json_build_object('id', id, 'title', title, 'lat', lat, 'lon', lon, 'meet_at', meet_at,
                   'by', (select nick from members where id = created_by), 't', created_at)
                  from meetpoints order by id desc limit 1),
    'messages', coalesce((select json_agg(json_build_object('id', g.id, 'kind', g.kind, 'body', g.body, 'lat', g.lat, 'lon', g.lon,
                   't', g.created_at, 'nick', (select nick from members where id = g.member_id)) order by g.id)
                  from (select * from messages where created_at > p_since order by id desc limit 100) g), '[]'),
    'pending', case when m.is_admin then coalesce((select json_agg(json_build_object('id', id, 'nick', nick, 't', created_at) order by created_at)
                  from members where status = 'pending'), '[]') end,
    'invite', case when m.is_admin then (select invite_code from settings where id = 1) end
  ) into res;
  return res;
end $$;

-- ---------- lokalizacja ----------
create or replace function public.set_sharing(p_token text, p_until timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _member(p_token);
  update members set share_until = p_until where id = m.id;
  if p_until is null or p_until <= now() then delete from positions where member_id = m.id; end if;
end $$;

create or replace function public.update_position(p_token text, p_lat double precision, p_lon double precision,
  p_alt double precision default null, p_acc double precision default null)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _member(p_token);
  if m.share_until is null or m.share_until <= now() then return; end if;
  insert into positions (member_id, lat, lon, alt, acc, updated_at) values (m.id, p_lat, p_lon, p_alt, p_acc, now())
  on conflict (member_id) do update set lat = excluded.lat, lon = excluded.lon, alt = excluded.alt, acc = excluded.acc, updated_at = now();
end $$;

-- ---------- zbiórka, czat, SOS ----------
create or replace function public.set_meetpoint(p_token text, p_title text, p_lat double precision, p_lon double precision, p_meet_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _member(p_token);
  insert into meetpoints (title, lat, lon, meet_at, created_by) values (left(btrim(p_title), 80), p_lat, p_lon, p_meet_at, m.id);
  insert into messages (member_id, kind, body, lat, lon) values (m.id, 'info',
    'Nowa zbiórka: ' || left(btrim(p_title), 80) || coalesce(' o ' || to_char(p_meet_at at time zone 'Europe/Paris', 'HH24:MI'), ''), p_lat, p_lon);
end $$;

create or replace function public.post_message(p_token text, p_body text, p_kind text default 'chat',
  p_lat double precision default null, p_lon double precision default null)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _member(p_token);
  if p_kind not in ('chat','sos') then raise exception 'ZLY_RODZAJ'; end if;
  if length(btrim(p_body)) = 0 then return; end if;
  insert into messages (member_id, kind, body, lat, lon) values (m.id, p_kind, left(btrim(p_body), 500), p_lat, p_lon);
end $$;

create or replace function public.set_nick(p_token text, p_nick text)
returns void language plpgsql security definer set search_path = public as $$
declare m members; n text := btrim(p_nick);
begin
  m := _member(p_token, false);
  if length(n) < 2 or length(n) > 24 then raise exception 'ZLA_KSYWA'; end if;
  if exists (select 1 from members where lower(nick) = lower(n) and id <> m.id and status <> 'rejected') then raise exception 'KSYWA_ZAJETA'; end if;
  update members set nick = n where id = m.id;
end $$;

-- ---------- administrator ----------
create or replace function public.admin_decide(p_token text, p_member uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_token);
  update members set status = case when p_approve then 'approved' else 'rejected' end where id = p_member;
end $$;

create or replace function public.admin_set_admin(p_token text, p_member uuid, p_is_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _admin(p_token);
  if p_member = m.id and not p_is_admin then raise exception 'NIE_MOZNA_ODEBRAC_SOBIE'; end if;
  update members set is_admin = p_is_admin where id = p_member and status = 'approved';
end $$;

create or replace function public.admin_remove(p_token text, p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _admin(p_token);
  if p_member = m.id then raise exception 'NIE_MOZNA_USUNAC_SIEBIE'; end if;
  delete from members where id = p_member;
end $$;

create or replace function public.admin_new_invite(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare c text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
begin
  perform _admin(p_token);
  update settings set invite_code = c where id = 1;
  return c;
end $$;

create or replace function public.admin_clear_chat(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_token);
  delete from messages where true;
  delete from meetpoints where true;
end $$;

-- Usuwa wszystkie dane grupy (po wyjeździe). Konto administratora zostaje.
create or replace function public.admin_wipe(p_token text)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  m := _admin(p_token);
  delete from messages where true;
  delete from meetpoints where true;
  delete from positions where true;
  delete from members where id <> m.id;
end $$;

-- Prawa: anon może wywoływać tylko funkcje publiczne
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.join_group(text, text), public.whoami(text), public.group_state(text, timestamptz),
  public.set_sharing(text, timestamptz), public.update_position(text, double precision, double precision, double precision, double precision),
  public.set_meetpoint(text, text, double precision, double precision, timestamptz),
  public.post_message(text, text, text, double precision, double precision), public.set_nick(text, text),
  public.admin_decide(text, uuid, boolean), public.admin_set_admin(text, uuid, boolean), public.admin_remove(text, uuid),
  public.admin_new_invite(text), public.admin_clear_chat(text), public.admin_wipe(text)
to anon, authenticated;

select 'Gotowe. Kod zaproszenia: ' || invite_code as wynik from public.settings;
