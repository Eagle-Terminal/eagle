create schema eagle_team;
revoke all on schema eagle_team from public, anon, authenticated, service_role;

create table eagle_team.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[[:alnum:]_.-]{1,40}$')
);
create unique index eagle_team_username on eagle_team.profiles (lower(username));

create table eagle_team.teams (
  id uuid primary key,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  owner_id uuid not null references eagle_team.profiles on delete cascade
);
create index eagle_team_owner on eagle_team.teams (owner_id);
create table eagle_team.members (
  team_id uuid references eagle_team.teams on delete cascade,
  profile_id uuid references eagle_team.profiles on delete cascade,
  role text not null check (role in ('Manager', 'Analyst', 'Trader')),
  primary key (team_id, profile_id)
);
create index eagle_team_member_profile on eagle_team.members (profile_id, team_id);
create table eagle_team.pending (
  team_id uuid references eagle_team.teams on delete cascade,
  profile_id uuid references eagle_team.profiles on delete cascade,
  role text not null check (role in ('Manager', 'Analyst', 'Trader')),
  direction text not null check (direction in ('request', 'invite')),
  primary key (team_id, profile_id)
);
create index eagle_team_pending_profile on eagle_team.pending (profile_id, team_id);

create function eagle_team.valid_content(content jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(content) = 'object'
    and content->>'kind' in ('note', 'watchlist', 'metrics')
    and jsonb_typeof(content->'title') = 'string' and char_length(content->>'title') between 1 and 160
    and jsonb_typeof(content->'text') = 'string' and char_length(content->>'text') <= 365000
    and octet_length(content::text) <= 1500000, false);
$$;

create table eagle_team.library (
  id uuid primary key,
  team_id uuid not null references eagle_team.teams on delete cascade,
  owner_id uuid not null references eagle_team.profiles on delete cascade,
  content jsonb not null check (eagle_team.valid_content(content)),
  everyone boolean not null default false,
  roles text[] not null default '{}',
  people uuid[] not null default '{}'
);
create index eagle_team_library_owner on eagle_team.library (owner_id);
create index eagle_team_library_team on eagle_team.library (team_id);
create table eagle_team.messages (
  id uuid primary key,
  room text not null,
  sender_id uuid not null references eagle_team.profiles on delete cascade,
  recipient_id uuid references eagle_team.profiles on delete cascade,
  text text not null default '' check (char_length(text) <= 4000),
  photo text check (char_length(photo) <= 120000 and photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'),
  content jsonb check (content is null or eagle_team.valid_content(content)),
  sent_at timestamptz not null default clock_timestamp(),
  check (text <> '' or photo is not null or content is not null)
);
create index eagle_team_message_room on eagle_team.messages (room, sent_at desc, id);
create index eagle_team_message_sender on eagle_team.messages (sender_id);
create index eagle_team_message_recipient on eagle_team.messages (recipient_id);

alter table eagle_team.profiles enable row level security;
alter table eagle_team.teams enable row level security;
alter table eagle_team.members enable row level security;
alter table eagle_team.pending enable row level security;
alter table eagle_team.library enable row level security;
alter table eagle_team.messages enable row level security;
revoke all on all tables in schema eagle_team from public, anon, authenticated, service_role;
revoke execute on all functions in schema eagle_team from public, anon, authenticated, service_role;

-- JWT claims come from PostgREST, never from a command, user metadata or HTTP headers.
-- Scope both GUCs to this call. In particular a missing session cannot inherit a value
-- from another transaction or a server request. Reuse the same IAM check as /api/access.
create schema eagle_rpc;
revoke all on schema eagle_rpc from public, anon, authenticated, service_role;
grant usage on schema eagle_rpc to authenticated;

create function eagle_rpc.member_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  viewer uuid := auth.uid();
  previous_actor text := current_setting('eagle.actor_id', true);
  previous_session text := current_setting('eagle.session_id', true);
  allowed boolean;
begin
  if viewer is null or claims->>'sub' is distinct from viewer::text
    or claims->>'role' is distinct from 'authenticated'
    or nullif(claims->>'session_id', '') is null then
    raise exception 'Session required' using errcode = '42501';
  end if;
  perform set_config('eagle.actor_id', viewer::text, true),
          set_config('eagle.session_id', claims->>'session_id', true);
  allowed := iam.can_access();
  -- Restore the caller's context explicitly. Hosted Postgres restricts
  -- custom parameters in CREATE FUNCTION ... SET. Errors roll back SET LOCAL.
  perform set_config('eagle.actor_id', coalesce(previous_actor, ''), true),
          set_config('eagle.session_id', coalesce(previous_session, ''), true);
  if allowed is not true then
    raise exception 'Active membership required' using errcode = '42501';
  end if;
  return viewer;
end;
$$;
revoke all on function eagle_rpc.member_id() from public, anon, authenticated, service_role;
grant execute on function eagle_rpc.member_id() to authenticated;

-- Every private Team implementation, including username creation, checks IAM.
create function eagle_team.actor(require_profile boolean default true) returns uuid
language plpgsql stable set search_path = '' as $$
declare viewer uuid := eagle_rpc.member_id();
begin
  if require_profile and not exists (select from eagle_team.profiles p where p.id = viewer) then
    raise exception 'Team username required' using errcode = '42501';
  end if;
  return viewer;
end;
$$;

create function eagle_team.role_for(viewer uuid, team uuid) returns text
language sql stable set search_path = '' as $$
  select m.role from eagle_team.members m where m.team_id = team and m.profile_id = viewer;
$$;

create function eagle_team.can_open_room(viewer uuid, room_name text) returns boolean
language plpgsql stable set search_path = '' as $$
declare first_id text; second_id text;
begin
  if room_name = 'global' then return true; end if;
  if room_name ~ '^team:[0-9a-f-]{36}$' then
    return eagle_team.role_for(viewer, substring(room_name from 6)::uuid) is not null;
  end if;
  if room_name !~ '^direct:[0-9a-f-]{36}:[0-9a-f-]{36}$' or room_name is null then return false; end if;
  first_id := split_part(room_name, ':', 2);
  second_id := split_part(room_name, ':', 3);
  return first_id < second_id and (viewer::text in (first_id, second_id)) and exists (
    select 1 from eagle_team.profiles p
    where p.id = (case when viewer::text = first_id then second_id else first_id end)::uuid
  );
end;
$$;

create function eagle_rpc.eagle_team_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.username)
    from eagle_team.profiles p where p.id = v.id)
  from (select eagle_team.actor(false) as id) v;
$$;

create function eagle_rpc.eagle_team_set_username(value text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare viewer uuid := eagle_team.actor(false); handle text := regexp_replace(btrim(value), '^@', '');
begin
  if handle is null or handle !~ '^[[:alnum:]_.-]{1,40}$' then
    raise exception 'Use letters, numbers, dots, hyphens or underscores for your username' using errcode = '22023';
  end if;
  insert into eagle_team.profiles (id, username) values (viewer, handle)
  on conflict (id) do update set username = excluded.username;
  return jsonb_build_object('id', viewer, 'username', handle, 'name', handle);
end;
$$;

create function eagle_rpc.eagle_team_find_username(value text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.username)
    from eagle_team.profiles p
    where lower(p.username) = lower(regexp_replace(btrim(value), '^@', '')) and p.id <> v.id)
  from (select eagle_team.actor() as id) v;
$$;

create function eagle_rpc.eagle_team_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare viewer uuid := eagle_team.actor();
begin
  return (
    with visible_teams as (
      select t.*, eagle_team.role_for(viewer, t.id) as viewer_role from eagle_team.teams t
    ), contacted as (
      select case when m.sender_id = viewer then m.recipient_id else m.sender_id end as id,
        max(m.sent_at) as latest
      from eagle_team.messages m
      where (m.sender_id = viewer and m.recipient_id is not null) or m.recipient_id = viewer
      group by 1
      order by 2 desc
      limit 100
    ), profiles as (
      select viewer as id
      union select id from contacted
      union select m.profile_id from eagle_team.members m join visible_teams t on t.id = m.team_id where t.viewer_role is not null
      union select p.profile_id from eagle_team.pending p join visible_teams t on t.id = p.team_id where t.viewer_role = 'Manager'
      union select l.owner_id from eagle_team.library l join visible_teams t on t.id = l.team_id
        where t.viewer_role is not null and (l.everyone or t.viewer_role = 'Manager' or l.owner_id = viewer
          or t.viewer_role = any(l.roles) or viewer = any(l.people))
    )
    select jsonb_build_object(
      'profiles', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'name', p.username))
        from eagle_team.profiles p join profiles q on q.id = p.id), '[]'::jsonb),
      'contacts', coalesce((select jsonb_agg(id order by latest desc) from contacted), '[]'::jsonb),
      'teams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'ownerId', case when t.viewer_role is not null then t.owner_id::text else '' end,
        'members', coalesce((select jsonb_agg(jsonb_build_object('profileId', m.profile_id, 'role', m.role))
          from eagle_team.members m where m.team_id = t.id and t.viewer_role is not null), '[]'::jsonb),
        'pending', coalesce((select jsonb_agg(jsonb_build_object('profileId', p.profile_id, 'role', p.role, 'direction', p.direction))
          from eagle_team.pending p where p.team_id = t.id and (t.viewer_role = 'Manager' or p.profile_id = viewer)), '[]'::jsonb),
        'library', coalesce((select jsonb_agg(jsonb_build_object(
          'id', l.id, 'ownerId', l.owner_id, 'content', l.content, 'audience',
          case when t.viewer_role = 'Manager' then jsonb_build_object('everyone', l.everyone, 'roles', l.roles, 'people', l.people)
          else '{"everyone":false,"roles":[],"people":[]}'::jsonb end))
          from eagle_team.library l where l.team_id = t.id and t.viewer_role is not null and
            (l.everyone or t.viewer_role = 'Manager' or l.owner_id = viewer or t.viewer_role = any(l.roles) or viewer = any(l.people))), '[]'::jsonb)
        ) order by t.name, t.id) from visible_teams t), '[]'::jsonb)
    )
  );
end;
$$;

create function eagle_rpc.eagle_team_messages(room_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare viewer uuid := eagle_team.actor();
begin
  if not eagle_team.can_open_room(viewer, room_name) then
    raise exception 'Chat access denied' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id', m.id, 'room', m.room, 'senderId', m.sender_id, 'senderUsername', p.username, 'text', m.text,
    'photo', m.photo, 'content', m.content, 'sentAt', floor(extract(epoch from m.sent_at) * 1000)
  )) order by m.sent_at, m.id)
  from (select * from eagle_team.messages msg where msg.room = room_name
    order by msg.sent_at desc, msg.id desc limit 60) m join eagle_team.profiles p on p.id = m.sender_id), '[]'::jsonb);
end;
$$;

create function eagle_rpc.eagle_team_command(command jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := eagle_team.actor();
  operation text := command->>'type';
  team uuid;
  target uuid;
  item uuid;
  viewer_role text;
  requested text := command->>'role';
  pending_row eagle_team.pending%rowtype;
  audience jsonb := command->'audience';
  room_name text := command->>'room';
begin
  if command is null or jsonb_typeof(command) <> 'object' or octet_length(command::text) > 1640000 then
    raise exception 'Invalid Team command' using errcode = '22023';
  end if;
  if operation = 'send' then
    if not eagle_team.can_open_room(viewer, room_name) then
      raise exception 'Chat access denied' using errcode = '42501';
    end if;
    if room_name like 'direct:%' then
      target := (case when split_part(room_name, ':', 2) = viewer::text then split_part(room_name, ':', 3) else split_part(room_name, ':', 2) end)::uuid;
    end if;
    insert into eagle_team.messages (id, room, sender_id, recipient_id, text, photo, content) values
      ((command->>'id')::uuid, room_name, viewer, target, coalesce(btrim(command->>'text'), ''), command->>'photo', command->'content')
    on conflict (id) do nothing;
    return found or exists (select 1 from eagle_team.messages m where m.id = (command->>'id')::uuid and m.room = room_name and m.sender_id = viewer);
  elsif operation = 'create' then
    item := (command->>'id')::uuid;
    insert into eagle_team.teams (id, name, owner_id) values (item, btrim(command->>'name'), viewer)
    on conflict (id) do nothing;
    if not found then return exists (select 1 from eagle_team.teams t where t.id = item and t.owner_id = viewer); end if;
    insert into eagle_team.members values (item, viewer, 'Manager');
    return true;
  end if;

  team := (command->>'teamId')::uuid;
  -- Serialize membership and sharing decisions within a team.
  perform 1 from eagle_team.teams t where t.id = team for update;
  if not found then return false; end if;
  perform eagle_team.actor(); -- Recheck after a potentially blocking lock.
  viewer_role := eagle_team.role_for(viewer, team);

  if operation in ('request', 'invite') then
    if operation = 'invite' then
      if viewer_role is distinct from 'Manager' then return false; end if;
      select p.id into target from eagle_team.profiles p where lower(p.username) = lower(regexp_replace(btrim(command->>'username'), '^@', ''));
    else
      target := viewer;
    end if;
    if target is null or eagle_team.role_for(target, team) is not null then return false; end if;
    insert into eagle_team.pending values (team, target, requested, operation)
      on conflict (team_id, profile_id) do nothing;
    return found;
  elsif operation = 'resolve' then
    target := (command->>'profileId')::uuid;
    select * into pending_row from eagle_team.pending p where p.team_id = team and p.profile_id = target;
    if not found or (pending_row.direction = 'request' and viewer_role is distinct from 'Manager')
      or (pending_row.direction = 'invite' and target <> viewer) then return false; end if;
    if jsonb_typeof(command->'accept') is distinct from 'boolean' then return false; end if;
    if (command->>'accept')::boolean then
      insert into eagle_team.members values (team, target, pending_row.role) on conflict do nothing;
    end if;
    delete from eagle_team.pending p where p.team_id = team and p.profile_id = target;
    return true;
  elsif operation = 'role' then
    target := (command->>'profileId')::uuid;
    if viewer_role is distinct from 'Manager' or exists (select 1 from eagle_team.teams t where t.id = team and t.owner_id = target) then return false; end if;
    update eagle_team.members m set role = requested where m.team_id = team and m.profile_id = target;
    return found;
  end if;

  if viewer_role is null then return false; end if;
  item := (command->>'id')::uuid;
  if operation = 'share' then
    insert into eagle_team.library (id, team_id, owner_id, content) values (item, team, viewer, command->'content')
    on conflict (id) do nothing;
    return found;
  elsif operation = 'access' then
    if viewer_role <> 'Manager' or jsonb_typeof(audience->'everyone') is distinct from 'boolean'
      or jsonb_typeof(audience->'roles') is distinct from 'array' or jsonb_typeof(audience->'people') is distinct from 'array' then return false; end if;
    if exists (select 1 from jsonb_array_elements_text(audience->'roles') as r(value)
      where r.value is null or r.value not in ('Manager', 'Analyst', 'Trader'))
      or exists (select 1 from jsonb_array_elements_text(audience->'people') as p(value)
        where p.value is null or eagle_team.role_for(p.value::uuid, team) is null) then return false; end if;
    update eagle_team.library l set
      everyone = (audience->>'everyone')::boolean,
      roles = array(select distinct value from jsonb_array_elements_text(audience->'roles')),
      people = array(select distinct value::uuid from jsonb_array_elements_text(audience->'people'))
    where l.id = item and l.team_id = team;
    return found;
  elsif operation = 'unshare' then
    delete from eagle_team.library l where l.id = item and l.team_id = team and (viewer_role = 'Manager' or l.owner_id = viewer);
    return found;
  end if;
  return false;
end;
$$;

revoke execute on all functions in schema eagle_team from public, anon, authenticated, service_role;
-- Only invoker wrappers live in the Data API schema. The same IAM checks
-- protect the underlying implementations even for direct SQL calls.
create function public.eagle_team_profile() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_profile();
$$;
create function public.eagle_team_set_username(value text) returns jsonb
language sql security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_set_username($1);
$$;
create function public.eagle_team_find_username(value text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_find_username($1);
$$;
create function public.eagle_team_state() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_state();
$$;
create function public.eagle_team_messages(room_name text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_messages($1);
$$;
create function public.eagle_team_command(command jsonb) returns boolean
language sql security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_command($1);
$$;

revoke all on function eagle_rpc.eagle_team_profile(),
  eagle_rpc.eagle_team_set_username(text),
  eagle_rpc.eagle_team_find_username(text),
  eagle_rpc.eagle_team_state(),
  eagle_rpc.eagle_team_messages(text),
  eagle_rpc.eagle_team_command(jsonb),
  public.eagle_team_profile(),
  public.eagle_team_set_username(text),
  public.eagle_team_find_username(text),
  public.eagle_team_state(),
  public.eagle_team_messages(text),
  public.eagle_team_command(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function eagle_rpc.eagle_team_profile(),
  eagle_rpc.eagle_team_set_username(text),
  eagle_rpc.eagle_team_find_username(text),
  eagle_rpc.eagle_team_state(),
  eagle_rpc.eagle_team_messages(text),
  eagle_rpc.eagle_team_command(jsonb),
  public.eagle_team_profile(),
  public.eagle_team_set_username(text),
  public.eagle_team_find_username(text),
  public.eagle_team_state(),
  public.eagle_team_messages(text),
  public.eagle_team_command(jsonb)
  to authenticated;
