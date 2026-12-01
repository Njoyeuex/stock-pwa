-- The gérant gets the owner's rights: manage users and their permissions, stores,
-- the organization, and backups. One safeguard stays: a gérant can neither touch
-- the owner's membership nor make anyone owner, so the owner can't be locked out.

-- Memberships: USING sees the row before the change, WITH CHECK the row after it.
drop policy if exists memberships_write on public.memberships;
create policy memberships_write on public.memberships
  for all
  using (
    public.get_my_role(org_id) = 'proprietaire'
    or (public.get_my_role(org_id) = 'gerant' and role <> 'proprietaire')
  )
  with check (
    public.get_my_role(org_id) = 'proprietaire'
    or (public.get_my_role(org_id) = 'gerant' and role <> 'proprietaire')
  );

drop policy if exists stores_write on public.stores;
create policy stores_write on public.stores
  for all
  using (public.get_my_role(org_id) in ('proprietaire', 'gerant'))
  with check (public.get_my_role(org_id) in ('proprietaire', 'gerant'));

drop policy if exists organizations_update on public.organizations;
create policy organizations_update on public.organizations
  for update
  using (public.get_my_role(id) in ('proprietaire', 'gerant'))
  with check (public.get_my_role(id) in ('proprietaire', 'gerant'));

-- Members' login emails: every gérant, not only one holding perm_users.
create or replace function public.get_org_member_emails(p_org_id uuid)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = public, auth
as $$
  select m.user_id, u.email::text
  from public.memberships m
  join auth.users u on u.id = m.user_id
  where m.org_id = p_org_id
    and exists (
      select 1 from public.memberships me
      where me.org_id = p_org_id
        and me.user_id = auth.uid()
        and me.is_active
        and me.role in ('proprietaire', 'gerant')
    );
$$;

-- restore_backup: same body as live, with its owner checks widened to the gérant.
do $$
declare
  v_def text := pg_get_functiondef('public.restore_backup(jsonb)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_def, 'role = ''proprietaire'' and is_active', 'role in (''proprietaire'', ''gerant'') and is_active');
  if v_new = v_def then
    raise exception 'restore_backup: owner check not found, nothing changed';
  end if;
  execute v_new;
end $$;
