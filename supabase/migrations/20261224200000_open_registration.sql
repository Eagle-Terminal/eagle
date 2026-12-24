-- Open registration with manual approval. Anyone with a confirmed address can
-- sign up, but every new account stays pending until an administrator approves it.
-- Apply before publishing the client that offers registration. No existing
-- account, role, invitation or synchronized document is changed.
--
-- Supabase Auth owns auth.users, so the migration owner may be unable to drop a
-- trigger there directly. Each function below is used only by its own trigger
-- (eagle_invite_required and eagle_auth_invite_only), which CASCADE removes.
drop function iam.registration_guard() cascade;
drop function iam.require_auth_invitation() cascade;
do $$
begin
  if exists (select from pg_catalog.pg_trigger where tgrelid='auth.users'::regclass
      and tgname in ('eagle_invite_required','eagle_auth_invite_only')) then
    raise exception 'Invitation triggers are still installed';
  end if;
end $$;
drop function iam.bootstrap_invite(text);

-- Anyone can sign up with someone else's address and a password they know.
-- Auth keeps that password when the real owner opens the confirmation link, so
-- it must be discarded here: only a password set after proving control of the
-- address is valid. The publishable key can call Auth directly, therefore the
-- sign-up form cannot enforce this. Accounts already confirmed are not touched.
-- For the same reason an existing identity cannot move to another address. That
-- would hand the new address to whoever still holds the old password or session.
create function iam.protect_email_ownership() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Auth replaces the address with a hash when an operator soft-deletes a user.
  if new.deleted_at is null and lower(btrim(new.email)) is distinct from lower(btrim(old.email)) then
    raise exception 'The sign-in address cannot be changed' using errcode='42501';
  end if;
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    new.encrypted_password:=null;
  end if;
  return new;
end $$;
revoke all on function iam.protect_email_ownership() from public, anon, authenticated, service_role, eagle_api;
create trigger eagle_email_ownership before update on auth.users
  for each row execute function iam.protect_email_ownership();

-- Same checks as before, except for the Auth invitation. An address must still
-- be confirmed. Sessions older than that confirmation or than a reinstatement
-- are invalid.
create or replace function iam.identity_at(checked_at timestamptz) returns table (actor uuid, email_norm text, auth_invited_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select u.id, lower(btrim(u.email)), u.invited_at from auth.sessions s join auth.users u on u.id=s.user_id
  left join iam.accounts a on a.id=u.id
  where s.id=nullif(current_setting('eagle.session_id',true),'')::uuid
    and s.user_id=nullif(current_setting('eagle.actor_id',true),'')::uuid
    and (auth.uid() is null or auth.uid()=s.user_id)
    and (a.session_valid_after is null or s.created_at>a.session_valid_after)
    and (s.not_after is null or s.not_after>checked_at) and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=checked_at) and not u.is_anonymous
    and u.email_confirmed_at is not null and u.email is not null and s.created_at>=u.email_confirmed_at
$$;

-- Contact details for the administrative list only. Private to the engine, and
-- empty unless iam.command has already verified an owner or administrator.
create function iam.directory() returns table (id uuid, email text, username text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, u.email::text, p.username, u.created_at
  from iam.accounts a join auth.users u on u.id=a.id left join eagle_team.profiles p on p.id=a.id
  where iam.managing()
$$;
revoke all on function iam.directory() from public, anon, authenticated, service_role, eagle_api;
grant execute on function iam.directory() to eagle_engine;

-- Operator-only. The first owner registers like everyone else, then the
-- operator confirms the UUID. Never derived from sign-up order or metadata.
create or replace function iam.bootstrap_owner(target uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(678140,2);
  if exists(select from iam.accounts where role='owner')
    or not exists(select from auth.users u where u.id=target and u.email is not null
      and u.email_confirmed_at is not null and u.deleted_at is null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=clock_timestamp()))
  then raise exception 'Invalid first owner' using errcode='42501'; end if;
  update iam.accounts set status='active',role='owner',approved_at=now(),rev=rev+1,updated_at=now()
    where id=target and status='pending' and expires_at is null;
  if not found then raise exception 'Not pending' using errcode='PT409'; end if;
  perform ops.record_change(target,'account',target,2);
  insert into ops.audit_events(target_id,action,reason_code,request_id) values (target,'bootstrapOwner','operator',gen_random_uuid());
end $$;

-- Keep the existing function owner (eagle_engine), RLS policies and API grants.
create or replace function iam.command(body jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  person uuid; address text; a iam.accounts; target iam.accounts; h ops.sync_heads;
  verb text := body->>'action'; cmd uuid := (body->>'commandId')::uuid;
  dest uuid := (body->>'targetId')::uuid; expected bigint := (body->>'expectedRev')::bigint;
  change_role text := body->>'role'; invite_id uuid; version bigint; profile_id uuid;
  previous_role text;
  is_admin_action boolean := verb in ('invite','cancelInvite','approve','suspend','revoke','setRole','listAccounts','listInvites');
  receipt ops.receipts; fp text; result jsonb; position bigint; after_cursor bigint;
begin
  perform set_config('eagle.manage','off',true),set_config('eagle.target','',true);
  -- Compatibility: clients released before open registration send acceptInvite.
  if verb='acceptInvite' then verb:='register'; end if;
  select actor,email_norm into person,address from iam.identity();
  if person is null then raise exception 'Session required' using errcode='PT401'; end if;
  if jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>20000 or verb is null
    or (not is_admin_action and verb not in ('register','updateProfile','changes'))
    or (cmd is null and verb not in ('changes','listInvites','listAccounts'))
    then raise exception 'Invalid command' using errcode='22023'; end if;

  if is_admin_action or verb='register' then perform pg_advisory_xact_lock(678140,2); end if;
  -- The access decision, state and batches must come from the same snapshot.
  if verb='changes' then
    after_cursor:=(body->>'cursor')::bigint;
    select jsonb_build_object('reset',q.reset,'state',iam.access_state(),'batches',
      case when q.reset then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
        'cursor',c.cursor,'changes',c.changes) order by c.cursor) from ops.changes c
        where c.owner_id=person and c.generation=q.generation and c.cursor>after_cursor and c.cursor<=q.cursor),'[]'::jsonb) end)
      into result from (select sh.*, (body->>'generation')::uuid is distinct from sh.generation
        or after_cursor is null or after_cursor<sh.floor_cursor or after_cursor>sh.cursor or sh.cursor-after_cursor>100 as reset
        from ops.sync_heads sh where sh.owner_id=person) q;
    if result#>>'{state,account,status}' is distinct from 'active' then
      raise exception 'Access denied' using errcode='42501';
    end if;
    -- Cursors are unique per owner and generation. Any short range, including
    -- one missing an intermediate batch, requires the full snapshot.
    if result->>'reset'='false'
      and jsonb_array_length(result->'batches') <> (result#>>'{state,sync,cursor}')::bigint - after_cursor then
      result:=result || '{"reset":true,"batches":[]}'::jsonb;
    end if;
    return result;
  end if;
  select * into h from ops.sync_heads where owner_id=person for update;
  -- A separate statement in this VOLATILE function sees the commit that
  -- released the advisory or sync-head lock (READ COMMITTED).
  select email_norm into address from iam.identity_at(clock_timestamp()) where actor=person;
  if not found then raise exception 'Session required' using errcode='PT401'; end if;
  select * into a from iam.accounts where id=person;
  if verb<>'register' and (a.status is distinct from 'active' or a.expires_at<=clock_timestamp()) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if is_admin_action then
    if a.role not in ('owner','admin') then raise exception 'Insufficient role' using errcode='42501'; end if;
    perform set_config('eagle.manage','on',true);
    if verb='listAccounts' then
      -- invitedEmail remains for clients released before open registration.
      select coalesce(jsonb_agg(jsonb_build_object('id',acc.id,'role',acc.role,'status',acc.status,
        'expiresAt',acc.expires_at,'rev',acc.rev,'email',d.email,'username',d.username,'createdAt',d.created_at,
        'invitedEmail',(select i.email_norm from iam.invites i where i.accepted_by=acc.id
          order by i.accepted_at desc,i.id limit 1)) order by acc.created_at,acc.id),'[]'::jsonb)
        into result from iam.accounts acc left join iam.directory() d on d.id=acc.id;
      return result;
    elsif verb='listInvites' then
      select coalesce(jsonb_agg(jsonb_build_object('id',id,'email',email_norm,'expiresAt',expires_at,
        'rev',rev) order by created_at,id),'[]'::jsonb) into result from iam.invites where state='pending' and expires_at>clock_timestamp();
      return result;
    end if;
  end if;
  if verb='updateProfile' and (body->>'generation')::uuid is distinct from h.generation then
    raise exception 'Refresh required' using errcode='PT409';
  end if;
  fp:=encode(sha256(convert_to(body::text,'UTF8')),'hex');
  select * into receipt from ops.receipts where owner_id=person and generation=h.generation and command_id=cmd;
  if found then
    if receipt.fingerprint<>fp or receipt.expires_at<=clock_timestamp() then raise exception 'Command conflict' using errcode='PT409'; end if;
    return receipt.result;
  end if;

  if verb='register' then
    -- Anyone with a confirmed address can ask for access. Status and role are
    -- the table defaults (pending, member), never values from the request.
    if a.id is not null then raise exception 'Already registered' using errcode='PT409'; end if;
    insert into iam.accounts(id) values (person);
    insert into iam.profiles(owner_id,display_name) values(person,'Eagle');
    insert into ops.sync_heads(owner_id) values(person) returning * into h;
    position:=ops.record_change(person,'account',person,1);
    dest:=person;
    result:=jsonb_build_object('status','pending','id',person,'rev',1);
  elsif verb='updateProfile' then
    if jsonb_typeof(body->'displayName') is distinct from 'string' or length(btrim(body->>'displayName')) not between 1 and 80
      or body->>'displayName' ~ '[[:cntrl:]]' or (body->>'country') !~ '^[A-Z]{2}$' then
      raise exception 'Invalid profile' using errcode='22023';
    end if;
    update iam.profiles set display_name=btrim(body->>'displayName'),
      country=case when body?'country' then body->>'country' else country end, rev=rev+1,updated_at=clock_timestamp()
      where owner_id=person and rev=expected returning rev,id into version,profile_id;
    if not found then raise exception 'Profile conflict' using errcode='PT409'; end if;
    position:=ops.record_change(person,'profile',profile_id,version);
    result:=jsonb_build_object('id',profile_id,'rev',version,'cursor',position);
  -- Compatibility: reservations are no longer needed to register. They remain
  -- for clients released before open registration and never grant access.
  elsif verb='invite' then
    address:=lower(btrim(body->>'email'));
    if address is null or length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      then raise exception 'Invalid email' using errcode='22023'; end if;
    if exists(select from iam.invites where email_norm=address and state='accepted') then
      raise exception 'Already invited' using errcode='PT409';
    end if;
    update iam.invites set state='expired',rev=rev+1,updated_at=now() where email_norm=address and state='pending' and expires_at<=clock_timestamp();
    insert into iam.invites(email_norm,invited_by,expires_at) values(address,person,clock_timestamp()+interval '7 days') returning id into invite_id;
    result:=jsonb_build_object('id',invite_id,'rev',1);
    dest:=null;
  elsif verb='cancelInvite' then
    update iam.invites set state='cancelled',rev=rev+1,updated_at=now()
      where id=dest and rev=expected and state='pending' returning rev into version;
    if not found then raise exception 'Invite conflict' using errcode='PT409'; end if;
    result:=jsonb_build_object('id',dest,'rev',version);
    invite_id:=dest;
    dest:=null;
  else
    if dest is null or dest=person then raise exception 'Invalid target' using errcode='42501'; end if;
    perform set_config('eagle.target',dest::text,true);
    perform 1 from ops.sync_heads where owner_id=dest for update;
    select * into target from iam.accounts where id=dest for update;
    if not found or target.rev is distinct from expected then raise exception 'Account conflict' using errcode='PT409'; end if;
    if not exists (select from iam.identity_at(clock_timestamp()) where actor=person) then
      raise exception 'Session required' using errcode='PT401';
    end if;
    if a.expires_at<=clock_timestamp() then raise exception 'Access denied' using errcode='42501'; end if;
    if target.status='revoked' or (target.role<>'member' and a.role<>'owner')
      or (target.role='owner' and verb<>'setRole') or (verb='setRole' and a.role<>'owner') then
      raise exception 'Forbidden transition' using errcode='42501';
    end if;
    if verb='approve' and target.status in ('pending','suspended') and (target.expires_at is null or target.expires_at>clock_timestamp()) then
      target.status:='active';target.approved_by:=person;target.approved_at:=now();
    elsif verb='suspend' and target.status='active' then target.status:='suspended';
    elsif verb='revoke' then target.status:='revoked';
    elsif verb='setRole' and target.status='active' and change_role in ('owner','admin','member')
      and change_role<>target.role and (change_role<>'owner' or target.expires_at is null) then
      previous_role:=target.role;
      target.role:=change_role;
    else raise exception 'Invalid transition' using errcode='22023'; end if;
    update iam.accounts set status=target.status,role=target.role,approved_by=target.approved_by,
      approved_at=target.approved_at,rev=rev+1,updated_at=clock_timestamp() where id=dest returning rev into strict version;
    perform ops.record_change(dest,'account',dest,version);
    result:=jsonb_build_object('id',dest,'rev',version,'status',target.status,'role',target.role);
  end if;
  if verb<>'updateProfile' then
    insert into ops.audit_events(actor_id,target_id,action,reason_code,request_id,invite_id,role_before,role_after)
      values(person,dest,verb,'authorized',cmd,invite_id,previous_role,case when verb='setRole' then target.role end);
  end if;
  insert into ops.receipts(owner_id,generation,command_id,fingerprint,cursor,result)
    values(person,h.generation,cmd,fp,position,result);
  -- Writes can themselves block (for example on a profile or invitation).
  -- A late revocation rolls back the entire command, including its receipt.
  if not exists (select from iam.identity_at(clock_timestamp()) where actor=person
      and (verb<>'register' or email_norm=address)) then
    raise exception 'Session required' using errcode='PT401';
  end if;
  if a.expires_at<=clock_timestamp() then raise exception 'Access denied' using errcode='42501'; end if;
  return result;
end $$;
