-- Koi Visuals — audit hooks for quick plan/ban actions (owner only).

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
