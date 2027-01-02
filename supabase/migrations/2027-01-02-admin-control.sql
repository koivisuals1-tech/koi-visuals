-- Koi Visuals — full owner control: user management, configs, audit log, site-wide announcement.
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
