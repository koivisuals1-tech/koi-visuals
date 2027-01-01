-- Koi Visuals — Supabase schema (run in SQL Editor of a fresh project).
-- Only the anon/public key is ever shipped with the site or mod; RLS protects every table.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  favorite_feature text not null default '',
  bio text not null default '',
  show_status boolean not null default true,
  plan text not null default 'free' check (plan in ('free', 'premium')),
  play_seconds bigint not null default 0 check (play_seconds >= 0),
  sessions integer not null default 0 check (sessions >= 0),
  first_launch_at timestamptz,
  last_launch_at timestamptz,
  last_game text,
  client_version text,
  equipped jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_fmt check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  constraint profiles_bio_len check (char_length(bio) <= 200),
  constraint profiles_equipped_obj check (jsonb_typeof(equipped) = 'object')
);
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  constraint friendships_not_self check (requester_id <> addressee_id)
);
create unique index if not exists friendships_pair_key on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create table if not exists public.cloud_configs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cloud_configs_name_len check (char_length(name) between 1 and 60),
  constraint cloud_configs_payload_size check (pg_column_size(payload) <= 65536)
);
create index if not exists cloud_configs_user_idx on public.cloud_configs (user_id, updated_at desc);

create table if not exists public.link_codes (
  code text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes',
  created_at timestamptz not null default now()
);
create index if not exists link_codes_user_idx on public.link_codes (user_id);

-- ---------- grants + RLS ----------

revoke all on public.profiles, public.friendships, public.cloud_configs, public.link_codes from anon;
grant select, insert, update, delete on public.profiles, public.friendships, public.cloud_configs, public.link_codes to authenticated;

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.cloud_configs enable row level security;
alter table public.link_codes enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (true);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists friendships_select on public.friendships;
create policy friendships_select on public.friendships for select to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());
drop policy if exists friendships_delete on public.friendships;
create policy friendships_delete on public.friendships for delete to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists cloud_configs_all on public.cloud_configs;
create policy cloud_configs_all on public.cloud_configs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists link_codes_select on public.link_codes;
create policy link_codes_select on public.link_codes for select to authenticated using (user_id = auth.uid());

-- ---------- helpers / triggers ----------

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists cloud_configs_touch on public.cloud_configs;
create trigger cloud_configs_touch before update on public.cloud_configs for each row execute function public.touch_updated_at();

-- Keep privileged columns (plan, playtime, client info) out of reach of the profile editor.
create or replace function public.guard_profile_update() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    new.plan := old.plan;
    new.play_seconds := old.play_seconds;
    new.sessions := old.sessions;
    new.first_launch_at := old.first_launch_at;
    new.last_launch_at := old.last_launch_at;
    new.last_game := old.last_game;
    new.client_version := old.client_version;
    new.equipped := old.equipped;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile_update();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare
  base text;
  candidate text;
  n int := 0;
begin
  base := coalesce(nullif(new.raw_user_meta_data ->> 'username', ''), 'user_' || substr(new.id::text, 1, 8));
  if base !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'invalid_username';
  end if;
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = lower(candidate)) loop
    n := n + 1;
    candidate := substr(base, 1, 20 - length(n::text) - 1) || '_' || n::text;
  end loop;
  insert into public.profiles (id, username) values (new.id, candidate);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- cloud config limit ----------

create or replace function public.cloud_configs_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.cloud_configs where user_id = new.user_id) >= 40 then
    raise exception 'config_limit' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists cloud_configs_limit_before on public.cloud_configs;
create trigger cloud_configs_limit_before before insert on public.cloud_configs for each row execute function public.cloud_configs_limit();

-- ---------- RPC: friends ----------

create or replace function public.send_friend_request(target_username text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  target uuid;
  existing public.friendships%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if target_username is null or target_username !~ '^[A-Za-z0-9_]{3,20}$' then raise exception 'bad_username'; end if;
  select id into target from public.profiles where lower(username) = lower(target_username);
  if target is null then raise exception 'user_not_found'; end if;
  if target = me then raise exception 'self_request'; end if;
  select * into existing from public.friendships
    where least(requester_id, addressee_id) = least(me, target)
      and greatest(requester_id, addressee_id) = greatest(me, target);
  if found then
    if existing.status = 'accepted' then raise exception 'already_friends'; end if;
    if existing.requester_id = target then
      update public.friendships set status = 'accepted' where id = existing.id;
      return;
    end if;
    raise exception 'already_requested';
  end if;
  insert into public.friendships (requester_id, addressee_id) values (me, target);
end $$;

create or replace function public.respond_friend_request(request_id uuid, accept boolean) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  row public.friendships%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into row from public.friendships where id = request_id for update;
  if not found then raise exception 'request_not_found'; end if;
  if row.addressee_id <> me or row.status <> 'pending' then raise exception 'not_allowed'; end if;
  if accept then
    update public.friendships set status = 'accepted' where id = request_id;
  else
    delete from public.friendships where id = request_id;
  end if;
end $$;

-- ---------- RPC: one-time code to link the in-game mod ----------

create or replace function public.create_link_code() returns text
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  me uuid := auth.uid();
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  generated text := '';
  i int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  delete from public.link_codes where user_id = me;
  for i in 1..8 loop
    generated := generated || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  insert into public.link_codes (code, user_id) values (generated, me);
  return generated;
end $$;

revoke all on function public.send_friend_request(text) from public;
revoke all on function public.respond_friend_request(uuid, boolean) from public;
revoke all on function public.create_link_code() from public;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.create_link_code() to authenticated;
