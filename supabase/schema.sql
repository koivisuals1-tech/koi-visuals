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
  avatar_url text,
  banner_url text,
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

-- Keep privileged columns (plan, playtime, client info, media URLs) out of reach of
-- the profile editor. Media can only be changed through set_profile_media(); admin
-- RPCs may bypass the guard through transaction-local flags.
create or replace function public.guard_profile_update() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and coalesce(current_setting('app.admin_update', true), '') <> '1' then
    new.plan := old.plan;
    new.play_seconds := old.play_seconds;
    new.sessions := old.sessions;
    new.first_launch_at := old.first_launch_at;
    new.last_launch_at := old.last_launch_at;
    new.last_game := old.last_game;
    new.client_version := old.client_version;
    new.equipped := old.equipped;
    new.created_at := old.created_at;
    if coalesce(current_setting('app.media_update', true), '') <> '1' then
      new.avatar_url := old.avatar_url;
      new.banner_url := old.banner_url;
    end if;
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

-- ---------- profile media (avatar/banner) + owner-only admin ----------
-- Koi Visuals вЂ” custom profile media (avatar/banner) + owner-only admin panel.
-- Safe to re-run. The single owner is fixed by auth user id and can never be granted
-- to anyone else through the API; no table lets users promote themselves.

alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists banner_url text;

alter table public.profiles drop constraint if exists profiles_avatar_url_check;
alter table public.profiles add constraint profiles_avatar_url_check check (
  avatar_url is null or (
    char_length(avatar_url) <= 500 and
    avatar_url ~ '^https://excdxlprfizajdiphwvb[.]supabase[.]co/storage/v1/object/public/koi-media/[0-9a-f-]{36}/avatar-[0-9]{10,16}[.](webp|jpg|jpeg|png)$'
  )
);
alter table public.profiles drop constraint if exists profiles_banner_url_check;
alter table public.profiles add constraint profiles_banner_url_check check (
  banner_url is null or (
    char_length(banner_url) <= 500 and
    banner_url ~ '^https://excdxlprfizajdiphwvb[.]supabase[.]co/storage/v1/object/public/koi-media/[0-9a-f-]{36}/banner-[0-9]{10,16}[.](webp|jpg|jpeg|png)$'
  )
);

-- ---------- storage bucket + policies ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('koi-media', 'koi-media', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists koi_media_read on storage.objects;
create policy koi_media_read on storage.objects for select to public
  using (bucket_id = 'koi-media');

drop policy if exists koi_media_insert on storage.objects;
create policy koi_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'koi-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists koi_media_update on storage.objects;
create policy koi_media_update on storage.objects for update to authenticated
  using (bucket_id = 'koi-media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'koi-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists koi_media_delete on storage.objects;
create policy koi_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'koi-media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- guard: media only via validated RPC, admin RPC may bypass ----------

create or replace function public.guard_profile_update() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and coalesce(current_setting('app.admin_update', true), '') <> '1' then
    new.plan := old.plan;
    new.play_seconds := old.play_seconds;
    new.sessions := old.sessions;
    new.first_launch_at := old.first_launch_at;
    new.last_launch_at := old.last_launch_at;
    new.last_game := old.last_game;
    new.client_version := old.client_version;
    new.equipped := old.equipped;
    new.created_at := old.created_at;
    if coalesce(current_setting('app.media_update', true), '') <> '1' then
      new.avatar_url := old.avatar_url;
      new.banner_url := old.banner_url;
    end if;
  end if;
  return new;
end $$;

-- ---------- RPC: set avatar / banner after uploading to koi-media/<uid>/ ----------

create or replace function public.set_profile_media(p_kind text, p_url text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  prefix text;
  v_url text;
  result public.profiles%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_kind not in ('avatar', 'banner') then raise exception 'bad_kind'; end if;
  prefix := 'https://excdxlprfizajdiphwvb.supabase.co/storage/v1/object/public/koi-media/' || me::text || '/' || p_kind || '-';
  v_url := nullif(trim(coalesce(p_url, '')), '');
  if v_url is not null then
    if not starts_with(v_url, prefix) or v_url !~ ('[.](webp|jpg|jpeg|png)$') or char_length(v_url) > 500 then
      raise exception 'bad_media_url';
    end if;
  end if;
  perform set_config('app.media_update', '1', true);
  if p_kind = 'avatar' then
    update public.profiles set avatar_url = v_url where id = me returning * into result;
  else
    update public.profiles set banner_url = v_url where id = me returning * into result;
  end if;
  if result.id is null then raise exception 'profile_not_found'; end if;
  return jsonb_build_object('avatar_url', result.avatar_url, 'banner_url', result.banner_url);
end $$;

-- ---------- owner-only admin ----------

-- The only owner of the admin panel. Never exposed as a writable table or RPC.
create or replace function public.is_koi_owner() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select auth.uid() = '283437e2-1827-4bff-b58c-2b464a6dee82'::uuid
$$;

create or replace function public.admin_overview() returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  result jsonb;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  select jsonb_build_object(
    'stats', jsonb_build_object(
      'users', (select count(*) from auth.users),
      'confirmed', (select count(*) from auth.users where email_confirmed_at is not null),
      'premium', (select count(*) from public.profiles where plan = 'premium'),
      'configs', (select count(*) from public.cloud_configs),
      'friendships', (select count(*) from public.friendships where status = 'accepted'),
      'banned', (select count(*) from auth.users where banned_until is not null and banned_until > now())
    ),
    'users', coalesce((
      select jsonb_agg(s.x order by s.x->>'created_at' desc)
      from (
        select jsonb_build_object(
          'id', u.id,
          'email', u.email,
          'created_at', u.created_at,
          'last_sign_in_at', u.last_sign_in_at,
          'email_confirmed_at', u.email_confirmed_at,
          'banned', (u.banned_until is not null and u.banned_until > now()),
          'username', p.username,
          'plan', coalesce(p.plan, 'free'),
          'favorite_feature', p.favorite_feature,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'banner_url', p.banner_url,
          'show_status', p.show_status,
          'play_seconds', coalesce(p.play_seconds, 0),
          'sessions', coalesce(p.sessions, 0),
          'first_launch_at', p.first_launch_at,
          'last_launch_at', p.last_launch_at,
          'last_game', p.last_game,
          'client_version', p.client_version,
          'equipped', coalesce(p.equipped, '{}'::jsonb),
          'configs', (select count(*) from public.cloud_configs c where c.user_id = u.id)
        ) as x
        from auth.users u
        left join public.profiles p on p.id = u.id
        order by u.created_at desc
        limit 500
      ) s
    ), '[]'::jsonb)
  ) into result;
  return result;
end $$;

create or replace function public.admin_user_configs(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  result jsonb;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'updated_at', c.updated_at, 'payload', c.payload
  ) order by c.updated_at desc), '[]'::jsonb) into result
  from public.cloud_configs c where c.user_id = p_user;
  return result;
end $$;

create or replace function public.admin_set_ban(p_user uuid, p_banned boolean) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if p_user = '283437e2-1827-4bff-b58c-2b464a6dee82'::uuid then raise exception 'cannot_ban_owner'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'user_not_found'; end if;
  if p_banned then
    update auth.users set banned_until = now() + interval '100 years' where id = p_user;
    delete from auth.sessions where user_id = p_user;
    delete from auth.refresh_tokens where user_id = p_user::text;
  else
    update auth.users set banned_until = null where id = p_user;
  end if;
end $$;

create or replace function public.admin_set_plan(p_user uuid, p_plan text) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if p_plan not in ('free', 'premium') then raise exception 'bad_plan'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'user_not_found'; end if;
  perform set_config('app.admin_update', '1', true);
  update public.profiles set plan = p_plan where id = p_user;
end $$;

-- ---------- privileges ----------

revoke all on function public.set_profile_media(text, text) from public, anon;
revoke all on function public.is_koi_owner() from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_user_configs(uuid) from public, anon;
revoke all on function public.admin_set_ban(uuid, boolean) from public, anon;
revoke all on function public.admin_set_plan(uuid, text) from public, anon;

grant execute on function public.set_profile_media(text, text) to authenticated;
grant execute on function public.is_koi_owner() to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_user_configs(uuid) to authenticated;
grant execute on function public.admin_set_ban(uuid, boolean) to authenticated;
grant execute on function public.admin_set_plan(uuid, text) to authenticated;

-- Koi Visuals вЂ” full owner control: user management, configs, audit log, site-wide announcement.
-- Every function is SECURITY DEFINER and checks public.is_koi_owner() first.

create table if not exists public.admin_audit (
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from anon, authenticated;
revoke all on sequence public.admin_audit_id_seq from anon, authenticated;

create table if not exists public.site_settings (
  id smallint primary key default 1 check (id = 1),
  announcement text not null default '' check (char_length(announcement) <= 500),
  announcement_active boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.site_settings (id) values (1) on conflict (id) do nothing;
alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;
drop policy if exists site_settings_read on public.site_settings;
create policy site_settings_read on public.site_settings for select to anon, authenticated using (true);

-- Admin-created configs bypass the per-user 40 config limit.
create or replace function public.cloud_configs_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.admin_update', true), '') = '1' then
    return new;
  end if;
  if (select count(*) from public.cloud_configs where user_id = new.user_id) >= 40 then
    raise exception 'config_limit' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- ---------- users ----------

create or replace function public.admin_update_user(
  p_user uuid,
  p_username text,
  p_bio text,
  p_favorite text,
  p_plan text,
  p_show_status boolean,
  p_avatar_url text,
  p_banner_url text
) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  v_name text := btrim(coalesce(p_username, ''));
  v_av text := nullif(btrim(coalesce(p_avatar_url, '')), '');
  v_bn text := nullif(btrim(coalesce(p_banner_url, '')), '');
  v_plan text := coalesce(nullif(btrim(coalesce(p_plan, '')), ''), 'free');
  media_re constant text := '^https://excdxlprfizajdiphwvb[.]supabase[.]co/storage/v1/object/public/koi-media/[0-9a-f-]{36}/(avatar|banner)-[0-9]{10,16}[.](webp|jpg|jpeg|png)$';
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'user_not_found'; end if;
  if v_name !~ '^[A-Za-z0-9_]{3,20}$' then raise exception 'bad_username'; end if;
  if exists (select 1 from public.profiles where lower(username) = lower(v_name) and id <> p_user) then
    raise exception 'username_taken';
  end if;
  if v_plan not in ('free', 'premium') then raise exception 'bad_plan'; end if;
  if v_av is not null and (char_length(v_av) > 500 or v_av !~ media_re) then raise exception 'bad_media_url'; end if;
  if v_bn is not null and (char_length(v_bn) > 500 or v_bn !~ media_re) then raise exception 'bad_media_url'; end if;
  perform set_config('app.admin_update', '1', true);
  update public.profiles
     set username = v_name,
         bio = left(coalesce(p_bio, ''), 600),
         favorite_feature = left(coalesce(p_favorite, ''), 80),
         plan = v_plan,
         show_status = coalesce(p_show_status, true),
         avatar_url = v_av,
         banner_url = v_bn
   where id = p_user;
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (auth.uid(), 'update_user', p_user, jsonb_build_object('username', v_name, 'plan', v_plan));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete_user(p_user uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_name text;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if p_user = '283437e2-1827-4bff-b58c-2b464a6dee82'::uuid then raise exception 'cannot_delete_owner'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'user_not_found'; end if;
  v_name := coalesce((select username from public.profiles where id = p_user), '');
  begin
    delete from storage.objects
     where bucket_id = 'koi-media' and (storage.foldername(name))[1] = p_user::text;
  exception when others then
    null;
  end;
  delete from auth.users where id = p_user;
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (auth.uid(), 'delete_user', p_user, jsonb_build_object('username', v_name));
end $$;

-- ---------- cloud configs ----------

create or replace function public.admin_add_config(p_user uuid, p_name text, p_payload jsonb) returns uuid
language plpgsql security definer set search_path = public, auth as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_id uuid;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'user_not_found'; end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'bad_name'; end if;
  if pg_column_size(v_payload) > 65536 then raise exception 'payload_too_large'; end if;
  perform set_config('app.admin_update', '1', true);
  insert into public.cloud_configs (user_id, name, payload) values (p_user, v_name, v_payload) returning id into v_id;
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (auth.uid(), 'add_config', p_user, jsonb_build_object('config_id', v_id, 'name', v_name));
  return v_id;
end $$;

create or replace function public.admin_update_config(p_id uuid, p_name text, p_payload jsonb) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_user uuid;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  select user_id into v_user from public.cloud_configs where id = p_id;
  if v_user is null then raise exception 'config_not_found'; end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'bad_name'; end if;
  if pg_column_size(v_payload) > 65536 then raise exception 'payload_too_large'; end if;
  update public.cloud_configs
     set name = v_name, payload = v_payload, updated_at = now()
   where id = p_id;
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (auth.uid(), 'update_config', v_user, jsonb_build_object('config_id', p_id, 'name', v_name));
end $$;

create or replace function public.admin_delete_config(p_id uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_user uuid;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  select user_id into v_user from public.cloud_configs where id = p_id;
  if v_user is null then raise exception 'config_not_found'; end if;
  delete from public.cloud_configs where id = p_id;
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (auth.uid(), 'delete_config', v_user, jsonb_build_object('config_id', p_id));
end $$;

-- ---------- site settings + audit ----------

create or replace function public.admin_set_site_settings(p_announcement text, p_active boolean) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_text text := btrim(coalesce(p_announcement, ''));
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if char_length(v_text) > 500 then raise exception 'bad_announcement'; end if;
  insert into public.site_settings (id, announcement, announcement_active, updated_at)
  values (1, v_text, coalesce(p_active, false), now())
  on conflict (id) do update
    set announcement = excluded.announcement,
        announcement_active = excluded.announcement_active,
        updated_at = now();
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (auth.uid(), 'site_settings', null, jsonb_build_object('active', coalesce(p_active, false), 'announcement', v_text));
end $$;

create or replace function public.admin_audit_log(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  result jsonb;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into result
  from (
    select jsonb_build_object(
      'id', a.id,
      'action', a.action,
      'target_id', a.target_id,
      'details', a.details,
      'created_at', a.created_at,
      'actor_email', u.email
    ) as x
    from public.admin_audit a
    left join auth.users u on u.id = a.actor_id
    order by a.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 300))
  ) s;
  return result;
end $$;

-- ---------- privileges ----------

revoke all on function public.admin_update_user(uuid, text, text, text, text, boolean, text, text) from public, anon;
revoke all on function public.admin_delete_user(uuid) from public, anon;
revoke all on function public.admin_add_config(uuid, text, jsonb) from public, anon;
revoke all on function public.admin_update_config(uuid, text, jsonb) from public, anon;
revoke all on function public.admin_delete_config(uuid) from public, anon;
revoke all on function public.admin_set_site_settings(text, boolean) from public, anon;
revoke all on function public.admin_audit_log(integer) from public, anon;

grant execute on function public.admin_update_user(uuid, text, text, text, text, boolean, text, text) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;
grant execute on function public.admin_add_config(uuid, text, jsonb) to authenticated;
grant execute on function public.admin_update_config(uuid, text, jsonb) to authenticated;
grant execute on function public.admin_delete_config(uuid) to authenticated;
grant execute on function public.admin_set_site_settings(text, boolean) to authenticated;
grant execute on function public.admin_audit_log(integer) to authenticated;

-- Koi Visuals вЂ” audit hooks for quick plan/ban actions (owner only).

create or replace function public.admin_set_ban(p_user uuid, p_banned boolean) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  actor uuid := auth.uid();
  target_name text;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if p_user = '283437e2-1827-4bff-b58c-2b464a6dee82'::uuid then raise exception 'cannot_ban_owner'; end if;
  select coalesce(p.username, u.email) into target_name
    from auth.users u left join public.profiles p on p.id = u.id
    where u.id = p_user;
  if not found then raise exception 'user_not_found'; end if;
  if p_banned then
    update auth.users set banned_until = now() + interval '100 years' where id = p_user;
    delete from auth.sessions where user_id = p_user;
    delete from auth.refresh_tokens where user_id = p_user::text;
  else
    update auth.users set banned_until = null where id = p_user;
  end if;
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (actor, 'set_ban', p_user, jsonb_build_object('banned', p_banned, 'username', target_name));
end $$;

create or replace function public.admin_set_plan(p_user uuid, p_plan text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  actor uuid := auth.uid();
  target_name text;
begin
  if not public.is_koi_owner() then raise exception 'not_allowed'; end if;
  if p_plan not in ('free', 'premium') then raise exception 'bad_plan'; end if;
  select username into target_name from public.profiles where id = p_user;
  if not found then raise exception 'user_not_found'; end if;
  perform set_config('app.admin_update', '1', true);
  update public.profiles set plan = p_plan where id = p_user;
  insert into public.admin_audit (actor_id, action, target_id, details)
  values (actor, 'set_plan', p_user, jsonb_build_object('plan', p_plan, 'username', target_name));
end $$;

revoke all on function public.admin_set_ban(uuid, boolean) from public, anon;
revoke all on function public.admin_set_plan(uuid, text) from public, anon;
grant execute on function public.admin_set_ban(uuid, boolean) to authenticated;
grant execute on function public.admin_set_plan(uuid, text) to authenticated;
