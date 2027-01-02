-- Koi Visuals — custom profile media (avatar/banner) + owner-only admin panel.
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
