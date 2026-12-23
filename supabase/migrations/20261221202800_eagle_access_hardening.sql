-- Reinstatement must require a login newer than the suspension, even if the
-- previous refresh token still exists in Auth. Pending → active keeps its session.
alter table iam.accounts add column session_valid_after timestamptz;
create function iam.reset_session_cutoff() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status='suspended' and new.status='active' then
    new.session_valid_after:=clock_timestamp();
  end if;
  return new;
end $$;
revoke all on function iam.reset_session_cutoff() from public, anon, authenticated, service_role;
create trigger require_new_session before update of status on iam.accounts
  for each row execute function iam.reset_session_cutoff();

-- The Auth invitation endpoint sets invited_at after inserting the user, in
-- the same transaction. Check the final record to reject ordinary signup,
-- including for a reserved address. New registrations only, no backfilling.
create function iam.require_auth_invitation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users where id=new.id and invited_at is null) then
    raise exception 'An Auth invitation is required' using errcode='42501';
  end if;
  return null;
end $$;
revoke all on function iam.require_auth_invitation() from public, anon, authenticated, service_role;
create constraint trigger eagle_auth_invite_only after insert on auth.users
  deferrable initially deferred for each row execute function iam.require_auth_invitation();

create or replace function iam.identity() returns table (actor uuid, email_norm text)
language sql stable security definer set search_path = '' as $$
  select u.id, lower(btrim(u.email)) from auth.sessions s join auth.users u on u.id=s.user_id
  left join iam.accounts a on a.id=u.id
  where s.id=nullif(current_setting('eagle.session_id',true),'')::uuid
    and s.user_id=nullif(current_setting('eagle.actor_id',true),'')::uuid
    and (auth.uid() is null or auth.uid()=s.user_id)
    and (a.session_valid_after is null or s.created_at>a.session_valid_after)
    and (s.not_after is null or s.not_after>now()) and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now()) and not u.is_anonymous
    and u.email_confirmed_at is not null and u.email is not null and u.invited_at is not null
$$;
