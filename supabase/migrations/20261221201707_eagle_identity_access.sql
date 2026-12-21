-- Eagle Core, phase 2. Run as the new project's migration owner, once.
-- The login is provisioned without a password. Credentials never belong in migrations.
create role eagle_api login noinherit nobypassrls;
create role eagle_engine nologin noinherit nobypassrls;
grant eagle_engine, eagle_api to postgres;
create schema iam;
create schema ops;
revoke all on schema iam, ops from public, anon, authenticated, service_role;
grant usage on schema iam to eagle_api;
grant usage on schema iam, ops to eagle_engine;

create table iam.accounts (
  id uuid primary key references auth.users(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','active','suspended','revoked')),
  role text not null default 'member' check (role in ('owner','admin','member')),
  approved_by uuid references iam.accounts(id),
  approved_at timestamptz,
  expires_at timestamptz,
  rev bigint not null default 1 check (rev > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'active' or approved_at is not null),
  check (role <> 'owner' or (status='active' and expires_at is null))
);
create index accounts_status on iam.accounts(status,created_at);
create index accounts_approver on iam.accounts(approved_by);
create table iam.invites (
  id uuid primary key default gen_random_uuid(),
  email_norm text not null check (length(email_norm) between 3 and 254 and email_norm = lower(btrim(email_norm))
    and email_norm ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  invited_by uuid references iam.accounts(id), -- only the one-time operator invitation has no issuer
  expires_at timestamptz not null,
  state text not null default 'pending' check (state in ('pending','accepted','expired','cancelled')),
  accepted_by uuid references iam.accounts(id),
  accepted_at timestamptz,
  rev bigint not null default 1 check (rev > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state='accepted') = (accepted_by is not null) and (accepted_by is null)=(accepted_at is null))
);
create unique index invites_pending_email on iam.invites(email_norm) where state='pending';
create unique index invites_one_bootstrap on iam.invites((1)) where invited_by is null and state='pending';
create index invites_issuer on iam.invites(invited_by);
create index invites_recipient on iam.invites(accepted_by);
create index invites_deadline on iam.invites(expires_at);
create table iam.files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references iam.accounts(id),
  bucket text not null check (bucket='eagle-private'),
  object_key text not null check (object_key like owner_id::text || '/%' and object_key !~ '[.][.]'),
  purpose text not null check (purpose in ('avatar','note','cover')),
  media_type text not null check (media_type in ('image/jpeg','image/webp','image/png')),
  bytes bigint not null check (bytes > 0 and bytes <= 5242880),
  state text not null default 'pending' check (state in ('pending','ready','blocked','deleting')),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  rev bigint not null default 1 check (rev > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(bucket,object_key), unique(owner_id,id)
);
create index files_deadline on iam.files(state,expires_at);
create table iam.profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references iam.accounts(id),
  display_name text not null check (length(btrim(display_name)) between 1 and 80),
  country text check (country ~ '^[A-Z]{2}$'),
  avatar_id uuid,
  rev bigint not null default 1 check (rev > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id,avatar_id) references iam.files(owner_id,id)
);
create index profiles_avatar on iam.profiles(owner_id,avatar_id);
create table ops.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references iam.accounts(id),
  target_id uuid references iam.accounts(id),
  action text not null,
  reason_code text not null,
  request_id uuid not null,
  happened_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now()
);
create index audit_by_actor on ops.audit_events(actor_id,happened_at);
create index audit_by_target on ops.audit_events(target_id,happened_at);
create index audit_request on ops.audit_events(request_id);
create table ops.sync_heads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references iam.accounts(id),
  generation uuid not null default gen_random_uuid(),
  cursor bigint not null default 0,
  floor_cursor bigint not null default 0 check (floor_cursor >= 0 and floor_cursor <= cursor),
  updated_at timestamptz not null default now()
);
create table ops.changes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references iam.accounts(id),
  generation uuid not null,
  cursor bigint not null check (cursor>0),
  changes jsonb not null check (jsonb_typeof(changes)='array'),
  created_at timestamptz not null default now(),
  unique(owner_id,generation,cursor)
);
create index changes_date on ops.changes(created_at);
create table ops.receipts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references iam.accounts(id),
  generation uuid not null,
  command_id uuid not null,
  fingerprint text not null,
  cursor bigint,
  result jsonb not null,
  expires_at timestamptz not null default now()+interval '30 days',
  created_at timestamptz not null default now(),
  unique(owner_id,generation,command_id)
);
create index receipts_deadline on ops.receipts(expires_at);
revoke all on all tables in schema iam, ops from public, anon, authenticated, service_role, eagle_api;
alter table iam.accounts enable row level security;
alter table iam.invites enable row level security;
alter table iam.files enable row level security;
alter table iam.profiles enable row level security;
alter table ops.audit_events enable row level security;
alter table ops.sync_heads enable row level security;
alter table ops.changes enable row level security;
alter table ops.receipts enable row level security;

-- A private, narrow bridge to Auth. No role used by the app receives access to auth.*.
create function iam.identity() returns table (actor uuid, email_norm text)
language sql stable security definer set search_path = '' as $$
  select u.id, lower(btrim(u.email)) from auth.sessions s join auth.users u on u.id=s.user_id
  where s.id=nullif(current_setting('eagle.session_id',true),'')::uuid
    and s.user_id=nullif(current_setting('eagle.actor_id',true),'')::uuid
    and (auth.uid() is null or auth.uid()=s.user_id)
    and (s.not_after is null or s.not_after>now()) and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now()) and not u.is_anonymous
    and u.email_confirmed_at is not null and u.email is not null
$$;
-- Block open Auth registration even if the dashboard allows signups by default.
create function iam.registration_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from iam.invites i where i.email_norm=lower(btrim(new.email))
                and i.state='pending' and i.expires_at>clock_timestamp()) then
    raise exception 'Invitation required' using errcode='42501';
  end if;
  return new;
end $$;
create trigger eagle_invite_required before insert on auth.users for each row execute function iam.registration_guard();

-- Operator-only bootstrap. Neither signup nor user_metadata can assign owner.
create function iam.bootstrap_invite(address text) returns uuid
language plpgsql set search_path = '' as $$
declare invitation uuid;
begin
  perform pg_advisory_xact_lock(678140,2);
  if exists (select from iam.accounts) then raise exception 'Already initialized' using errcode='PT409'; end if;
  update iam.invites set state='cancelled', updated_at=now(),rev=rev+1 where invited_by is null and state='pending';
  insert into iam.invites(email_norm,expires_at) values (lower(btrim(address)), now()+interval '24 hours') returning id into invitation;
  insert into ops.audit_events(action,reason_code,request_id) values ('bootstrapInvite','operator',invitation);
  return invitation;
end $$;
create function iam.bootstrap_owner(target uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(678140,2);
  if exists(select from iam.accounts where role='owner')
    or not exists(select from iam.invites i join auth.users u on u.id=i.accepted_by
        where i.accepted_by=target and i.invited_by is null and i.state='accepted'
          and i.email_norm=lower(btrim(u.email)) and u.email_confirmed_at is not null and u.deleted_at is null)
  then raise exception 'Invalid first owner' using errcode='42501'; end if;
  update iam.accounts set status='active',role='owner',approved_at=now(),rev=rev+1,updated_at=now()
    where id=target and status='pending';
  if not found then raise exception 'Not pending' using errcode='PT409'; end if;
  perform ops.record_change(target,'account',target,2);
  insert into ops.audit_events(target_id,action,reason_code,request_id) values (target,'bootstrapOwner','operator',gen_random_uuid());
end $$;

-- The API login cannot access tables, set role to the engine, or invoke internal routines.
-- Only verified entry points can set the internal management and target scopes.
create function iam.actor() returns uuid language sql stable set search_path = '' as $$
  select nullif(current_setting('eagle.actor_id',true),'')::uuid
$$;
create function iam.managing() returns boolean language sql stable set search_path = '' as $$
  select current_setting('eagle.manage',true)='on'
$$;
create function ops.in_scope(person uuid) returns boolean language sql stable set search_path = '' as $$
  select person=iam.actor() or (iam.managing() and person=nullif(current_setting('eagle.target',true),'')::uuid)
$$;
grant select,insert,update on iam.accounts, iam.invites, iam.profiles, ops.sync_heads to eagle_engine;
grant select on iam.files to eagle_engine;
grant insert on ops.audit_events to eagle_engine;
grant select,insert on ops.changes,ops.receipts to eagle_engine;
create policy account_read on iam.accounts for select to eagle_engine
  using(id=(select iam.actor()) or (select iam.managing()));
create policy account_accept on iam.accounts for insert to eagle_engine
  with check(id=(select iam.actor()) and role='member' and status='pending');
create policy account_decision on iam.accounts for update to eagle_engine
  using((select iam.managing()) and ops.in_scope(id)) with check((select iam.managing()) and ops.in_scope(id));
create policy invite_read on iam.invites for select to eagle_engine
  using((select iam.managing()) or email_norm=(select email_norm from iam.identity()));
create policy invite_create on iam.invites for insert to eagle_engine
  with check((select iam.managing()) and invited_by=(select iam.actor()));
create policy invite_edit on iam.invites for update to eagle_engine
  using((select iam.managing()) or (state='pending' and email_norm=(select email_norm from iam.identity())))
  with check((select iam.managing()) or (accepted_by=(select iam.actor()) and state='accepted'));
create policy profile_read on iam.profiles for select to eagle_engine using(owner_id=(select iam.actor()));
create policy profile_new on iam.profiles for insert to eagle_engine with check(owner_id=(select iam.actor()));
create policy profile_edit on iam.profiles for update to eagle_engine
  using(owner_id=(select iam.actor())) with check(owner_id=(select iam.actor()));
create policy file_read on iam.files for select to eagle_engine using(owner_id=(select iam.actor()) and state='ready');
create policy audit_append on ops.audit_events for insert to eagle_engine with check(actor_id=(select iam.actor()));
create policy sync_read on ops.sync_heads for select to eagle_engine using(ops.in_scope(owner_id));
create policy sync_start on ops.sync_heads for insert to eagle_engine with check(owner_id=(select iam.actor()));
create policy sync_advance on ops.sync_heads for update to eagle_engine using(ops.in_scope(owner_id)) with check(ops.in_scope(owner_id));
create policy changes_read on ops.changes for select to eagle_engine using(owner_id=(select iam.actor()));
create policy changes_append on ops.changes for insert to eagle_engine with check(ops.in_scope(owner_id));
create policy receipts_read on ops.receipts for select to eagle_engine using(owner_id=(select iam.actor()));
create policy receipts_append on ops.receipts for insert to eagle_engine with check(owner_id=(select iam.actor()));

create function ops.record_change(person uuid, kind text, entity uuid, revision bigint) returns bigint
language plpgsql set search_path = '' as $$
declare h ops.sync_heads;
begin
  update ops.sync_heads set cursor=cursor+1,updated_at=clock_timestamp() where owner_id=person returning * into strict h;
  insert into ops.changes(owner_id,generation,cursor,changes)
  values(person,h.generation,h.cursor,jsonb_build_array(jsonb_build_object('type',kind,'id',entity,'rev',revision)));
  return h.cursor;
end $$;

create function iam.can_access() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select from iam.accounts a where a.id=(select actor from iam.identity())
    and a.status='active' and (a.expires_at is null or a.expires_at>now()))
$$;

create function iam.access_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare person uuid; a iam.accounts; p jsonb; h jsonb;
begin
  select actor into person from iam.identity();
  if person is null then raise exception 'Session required' using errcode='PT401'; end if;
  select * into a from iam.accounts where id=person;
  if a.status='active' and a.expires_at<=now() then a.status:='expired'; end if;
  if a.status='active' then
    select jsonb_build_object('id',id,'displayName',display_name,'country',country,'avatarId',avatar_id,'rev',rev)
      into p from iam.profiles where owner_id=person;
    select jsonb_build_object('generation',generation,'cursor',cursor,'floorCursor',floor_cursor)
      into h from ops.sync_heads where owner_id=person;
  end if;
  return jsonb_build_object('account',jsonb_build_object('id',person,'status',coalesce(a.status,'uninvited'),
    'role',coalesce(a.role,'member'),'rev',coalesce(a.rev,0),'expiresAt',a.expires_at),'profile',p,'sync',h);
end $$;

-- Admin commands use a single lock before taking any account locks. Profile writes only lock their own head.
create function iam.command(body jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  person uuid; address text; a iam.accounts; target iam.accounts; h ops.sync_heads;
  verb text := body->>'action'; cmd uuid := (body->>'commandId')::uuid;
  dest uuid := (body->>'targetId')::uuid; expected bigint := (body->>'expectedRev')::bigint;
  change_role text := body->>'role'; invite_id uuid; version bigint; profile_id uuid;
  is_admin_action boolean := verb in ('invite','cancelInvite','approve','suspend','revoke','setRole','listAccounts','listInvites');
  receipt ops.receipts; fp text; result jsonb; position bigint; after_cursor bigint;
begin
  perform set_config('eagle.manage','off',true),set_config('eagle.target','',true);
  select actor,email_norm into person,address from iam.identity();
  if person is null then raise exception 'Session required' using errcode='PT401'; end if;
  if jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>20000 or verb is null
    or (not is_admin_action and verb not in ('acceptInvite','updateProfile','changes'))
    or (cmd is null and verb not in ('changes','listInvites','listAccounts'))
    then raise exception 'Invalid command' using errcode='22023'; end if;

  if is_admin_action or verb='acceptInvite' then perform pg_advisory_xact_lock(678140,2); end if;
  -- Fresh reads under a consistent snapshot. Returning the state here prevents torn batches.
  if verb='changes' then
    if not iam.can_access() then raise exception 'Access denied' using errcode='42501'; end if;
    after_cursor:=(body->>'cursor')::bigint;
    select jsonb_build_object('reset',q.reset,'state',iam.access_state(),'batches',
      case when q.reset then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
        'cursor',c.cursor,'changes',c.changes) order by c.cursor) from ops.changes c
        where c.owner_id=person and c.generation=q.generation and c.cursor>after_cursor and c.cursor<=q.cursor),'[]'::jsonb) end)
      into result from (select sh.*, (body->>'generation')::uuid is distinct from sh.generation
        or after_cursor is null or after_cursor<sh.floor_cursor or after_cursor>sh.cursor or sh.cursor-after_cursor>100 as reset
        from ops.sync_heads sh where sh.owner_id=person) q;
    return result;
  end if;
  select * into h from ops.sync_heads where owner_id=person for update;
  select * into a from iam.accounts where id=person;
  if verb<>'acceptInvite' and (a.status is distinct from 'active' or a.expires_at<=now()) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if is_admin_action then
    if a.role not in ('owner','admin') then raise exception 'Insufficient role' using errcode='42501'; end if;
    perform set_config('eagle.manage','on',true);
    if verb='listAccounts' then
      select coalesce(jsonb_agg(jsonb_build_object('id',acc.id,'role',acc.role,'status',acc.status,
        'expiresAt',acc.expires_at,'rev',acc.rev,'invitedEmail',i.email_norm) order by acc.created_at,acc.id),'[]'::jsonb)
        into result from iam.accounts acc left join iam.invites i on i.accepted_by=acc.id;
      return result;
    elsif verb='listInvites' then
      select coalesce(jsonb_agg(jsonb_build_object('id',id,'email',email_norm,'expiresAt',expires_at,
        'rev',rev) order by created_at,id),'[]'::jsonb) into result from iam.invites where state='pending' and expires_at>now();
      return result;
    end if;
  end if;
  if verb='updateProfile' and (body->>'generation')::uuid is distinct from h.generation then
    raise exception 'Refresh required' using errcode='PT409';
  end if;
  fp:=encode(sha256(convert_to(body::text,'UTF8')),'hex');
  select * into receipt from ops.receipts where owner_id=person and generation=h.generation and command_id=cmd;
  if found then
    if receipt.fingerprint<>fp or receipt.expires_at<=now() then raise exception 'Command conflict' using errcode='PT409'; end if;
    return receipt.result;
  end if;

  if verb='acceptInvite' then
    if a.id is not null then raise exception 'Already accepted' using errcode='PT409'; end if;
    select id into invite_id from iam.invites where email_norm=address and state='pending' and expires_at>clock_timestamp() for update;
    if invite_id is null then raise exception 'Invitation required' using errcode='42501'; end if;
    insert into iam.accounts(id) values (person);
    insert into iam.profiles(owner_id,display_name) values(person,'Eagle');
    insert into ops.sync_heads(owner_id) values(person) returning * into h;
    update iam.invites set accepted_by=person,accepted_at=now(),state='accepted',rev=rev+1,updated_at=now() where id=invite_id;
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
  elsif verb='invite' then
    address:=lower(btrim(body->>'email'));
    if address is null or length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      then raise exception 'Invalid email' using errcode='22023'; end if;
    if exists(select from iam.invites where email_norm=address and state='accepted') then
      raise exception 'Already invited' using errcode='PT409';
    end if;
    update iam.invites set state='expired',rev=rev+1,updated_at=now() where email_norm=address and state='pending' and expires_at<=now();
    insert into iam.invites(email_norm,invited_by,expires_at) values(address,person,now()+interval '7 days') returning id into invite_id;
    result:=jsonb_build_object('id',invite_id,'rev',1);
    dest:=null;
  elsif verb='cancelInvite' then
    update iam.invites set state='cancelled',rev=rev+1,updated_at=now()
      where id=dest and rev=expected and state='pending' returning rev into version;
    if not found then raise exception 'Invite conflict' using errcode='PT409'; end if;
    result:=jsonb_build_object('id',dest,'rev',version);
    dest:=null;
  else
    if dest is null or dest=person then raise exception 'Invalid target' using errcode='42501'; end if;
    perform set_config('eagle.target',dest::text,true);
    perform 1 from ops.sync_heads where owner_id=dest for update;
    select * into target from iam.accounts where id=dest for update;
    if not found or target.rev is distinct from expected then raise exception 'Account conflict' using errcode='PT409'; end if;
    if target.status='revoked' or (target.role<>'member' and a.role<>'owner')
      or (target.role='owner' and verb<>'setRole') or (verb='setRole' and a.role<>'owner') then
      raise exception 'Forbidden transition' using errcode='42501';
    end if;
    if verb='approve' and target.status in ('pending','suspended') and (target.expires_at is null or target.expires_at>now()) then
      target.status:='active';target.approved_by:=person;target.approved_at:=now();
    elsif verb='suspend' and target.status='active' then target.status:='suspended';
    elsif verb='revoke' then target.status:='revoked';
    elsif verb='setRole' and target.status='active' and change_role in ('owner','admin','member')
      and change_role<>target.role and (change_role<>'owner' or target.expires_at is null) then target.role:=change_role;
    else raise exception 'Invalid transition' using errcode='22023'; end if;
    update iam.accounts set status=target.status,role=target.role,approved_by=target.approved_by,
      approved_at=target.approved_at,rev=rev+1,updated_at=clock_timestamp() where id=dest returning rev into strict version;
    perform ops.record_change(dest,'account',dest,version);
    result:=jsonb_build_object('id',dest,'rev',version,'status',target.status,'role',target.role);
  end if;
  if verb<>'updateProfile' then
    insert into ops.audit_events(actor_id,target_id,action,reason_code,request_id)
      values(person,dest,verb,'authorized',cmd);
  end if;
  insert into ops.receipts(owner_id,generation,command_id,fingerprint,cursor,result)
    values(person,h.generation,cmd,fp,position,result);
  return result;
end $$;

-- Operator maintenance. Only retire whole batches contiguous with the current
-- floor. Readers with a cursor below the new floor must fetch a fresh state.
create function ops.prune_sync(person uuid) returns void language plpgsql set search_path = '' as $$
declare h ops.sync_heads; cutoff timestamptz:=now()-interval '30 days'; next_floor bigint;
begin
  select * into strict h from ops.sync_heads where owner_id=person for update;
  select coalesce(min(cursor)-1,h.cursor) into next_floor from ops.changes
    where owner_id=person and generation=h.generation and created_at>=cutoff;
  delete from ops.changes where owner_id=person and generation=h.generation and cursor<=next_floor;
  update ops.sync_heads set floor_cursor=greatest(floor_cursor,next_floor) where owner_id=person;
  delete from ops.receipts where owner_id=person and expires_at<=now();
end $$;

-- Only the three application calls are exposed to the API login.
revoke all on all functions in schema iam, ops from public, anon, authenticated, service_role, eagle_api;
grant execute on function iam.actor(),iam.managing(),iam.identity(),ops.in_scope(uuid),
  ops.record_change(uuid,text,uuid,bigint) to eagle_engine;
grant create on schema iam to eagle_engine;
alter function iam.can_access() owner to eagle_engine;
alter function iam.access_state() owner to eagle_engine;
alter function iam.command(jsonb) owner to eagle_engine;
revoke create on schema iam from eagle_engine;
grant execute on function iam.can_access(),iam.access_state(),iam.command(jsonb) to eagle_api;
