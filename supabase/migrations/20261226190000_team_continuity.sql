-- Keep saved Journal copies. An old link is never a valid link for a republished copy.
alter table eagle_team.journal_shares add column disabled boolean not null default false;

-- Rotate the identifier immediately so an old publish form cannot revive a disabled
-- snapshot. The disabled identifier is for management only, never for guests.
create function eagle_team.retire_journal_links() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_schema = 'iam' then
    if old.status is distinct from new.status and new.status in ('suspended','revoked') then
      update eagle_team.journal_shares set disabled=true, id=gen_random_uuid()
        where publisher_id=new.id and not disabled;
    end if;
  elsif old.role='Manager' and (tg_op='DELETE' or new.role<>'Manager') then
    update eagle_team.journal_shares set disabled=true, id=gen_random_uuid()
      where team_id=old.team_id and publisher_id=old.profile_id and not disabled;
  end if;
  return null;
end $$;
revoke all on function eagle_team.retire_journal_links() from public, anon, authenticated, service_role, eagle_api, eagle_engine;
create trigger retire_journal_on_account_change after update of status on iam.accounts
  for each row execute function eagle_team.retire_journal_links();
create trigger retire_journal_on_manager_change after update of role or delete on eagle_team.members
  for each row execute function eagle_team.retire_journal_links();

-- Keep currently valid shares intact. Do not revive previously blocked links.
update eagle_team.journal_shares s set disabled=true, id=gen_random_uuid()
where not exists (
  select from eagle_team.members m join iam.accounts a on a.id=m.profile_id
  where m.team_id=s.team_id and m.profile_id=s.publisher_id and m.role='Manager' and a.status='active'
);

create or replace function eagle_rpc.eagle_team_journal_shares(action text, team uuid, share uuid, snapshot jsonb, source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := eagle_team.actor();
  saved uuid;
begin
  -- Recheck the session after waiting for either IAM or the membership.
  perform 1 from iam.accounts a where a.id = viewer for share;
  perform 1 from eagle_team.members m
  where m.team_id = team and m.profile_id = viewer and m.role = 'Manager' for share;
  if not found then
    raise exception 'Team manager required' using errcode = '42501';
  end if;
  perform eagle_team.actor();

  if action = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.snapshot->>'name', 'disabled', s.disabled, 'source', s.source_id,
      'fields', array(select jsonb_object_keys(s.snapshot->'data')))
      order by lower(s.snapshot->>'name'), s.id) from eagle_team.journal_shares s where s.team_id = team), '[]'::jsonb);
  end if;
  if action = 'revoke' then
    delete from eagle_team.journal_shares s where s.team_id = team and s.id = share;
    return to_jsonb(found);
  end if;
  if action is distinct from 'publish' or coalesce(char_length(source), 0) not between 1 and 100 or
    jsonb_typeof(snapshot) is distinct from 'object' or
    octet_length(snapshot::text) > 1000000 or snapshot - array['name','theme','panels','data'] <> '{}'::jsonb or
    jsonb_typeof(snapshot->'name') is distinct from 'string' or
    char_length(btrim(snapshot->>'name')) not between 1 and 80 or
    coalesce(snapshot->>'theme', '') not in ('dark','light','golden-hour') or
    jsonb_typeof(snapshot->'panels') is distinct from 'array' or
    jsonb_typeof(snapshot->'data') is distinct from 'object' or
    (snapshot->'data') - array['trades','positions','notes','notebook','books'] <> '{}'::jsonb
  then
    raise exception 'Invalid Journal dashboard' using errcode = '22023';
  end if;
  if jsonb_array_length(snapshot->'panels') > 60 or exists (
    select from jsonb_array_elements(snapshot->'panels') as panel
    where jsonb_typeof(panel) is distinct from 'object'
      or panel - array['id','kind','x','y','w','h'] <> '{}'::jsonb
      or coalesce(panel->>'kind', '') not in (
        'notes','open-positions','journal-trades','journal-notebook','journal-model-books','journal-exposure',
        'journal-open-risk','journal-recent-trades','journal-performance','journal-pnl-curve','journal-calendar'
      )
  ) then
    raise exception 'Only Journal apps can be shared' using errcode = '22023';
  end if;

  if share is null then
    insert into eagle_team.journal_shares (team_id, publisher_id, snapshot, source_id)
      values (team, viewer, $4, source) returning id into saved;
  else
    update eagle_team.journal_shares s
      set snapshot = $4, publisher_id = viewer, source_id = source, disabled = false,
          id = case when s.disabled then gen_random_uuid() else s.id end
      where s.team_id = team and s.id = share returning s.id into saved;
  end if;
  return to_jsonb(saved);
end;
$$;

create or replace function eagle_guest.journal_snapshot(link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select s.snapshot
  from eagle_team.journal_shares s
  join eagle_team.members m on m.team_id = s.team_id and m.profile_id = s.publisher_id
  join iam.accounts a on a.id = s.publisher_id
  join auth.users u on u.id = s.publisher_id
  where s.id = link and not s.disabled and m.role = 'Manager' and a.status = 'active'
    and (a.expires_at is null or a.expires_at > now())
    and u.deleted_at is null and not u.is_anonymous and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now());
$$;

-- Only the server may request a recovery. Never promote anyone when an account
-- is disabled. A temporary suspension alone does not permit taking over a Team.
create function iam.team_recovery(body jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  person uuid;
  team uuid;
  previous uuid;
  successor uuid;
  request uuid;
  result jsonb;
begin
  if body->>'action' = 'recoverTeam' then
    -- Same lock as iam.command. Membership commands use a lock on the Team.
    perform pg_advisory_xact_lock(678140,2);
  end if;
  select a.id into person from iam.identity_at(clock_timestamp()) i
    join iam.accounts a on a.id=i.actor
    where a.status='active' and a.role='owner' and (a.expires_at is null or a.expires_at>clock_timestamp());
  if person is null then raise exception 'Owner required' using errcode='42501'; end if;

  if body->>'action' = 'listAccounts' then
    -- No snapshots, files, invitations or private content leave the database.
    select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'previousOwnerId',t.owner_id,
      'candidates',coalesce((
        select jsonb_agg(m.profile_id order by m.profile_id)
        from eagle_team.members m join iam.accounts a on a.id=m.profile_id join auth.users u on u.id=m.profile_id
        where m.team_id=t.id and m.profile_id<>person and a.status='active'
          and (a.expires_at is null or a.expires_at>clock_timestamp())
          and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null
          and (u.banned_until is null or u.banned_until<=clock_timestamp())
      ),'[]'::jsonb)) order by t.name,t.id),'[]'::jsonb)
    into result from eagle_team.teams t join iam.accounts former on former.id=t.owner_id
    where former.status='revoked' and not exists (
      select from eagle_team.members m join iam.accounts a on a.id=m.profile_id
      where m.team_id=t.id and m.role='Manager' and a.status<>'revoked'
    );
    return result;
  end if;
  if body->>'action' is distinct from 'recoverTeam' then raise exception 'Invalid command' using errcode='22023'; end if;
  team := (body->>'teamId')::uuid;
  successor := (body->>'targetId')::uuid;
  request := (body->>'commandId')::uuid;
  if request is null or successor is null or team is null or successor=person then
    raise exception 'Invalid successor' using errcode='42501';
  end if;
  select t.owner_id into previous from eagle_team.teams t where t.id=team for update;
  if previous is null or previous is distinct from (body->>'previousOwnerId')::uuid
    or not exists(select from iam.accounts a where a.id=previous and a.status='revoked')
    or exists(select from eagle_team.members m join iam.accounts a on a.id=m.profile_id
      where m.team_id=team and m.role='Manager' and a.status<>'revoked')
    or not exists(select from eagle_team.members m join iam.accounts a on a.id=m.profile_id
      join auth.users u on u.id=m.profile_id
      where m.team_id=team and m.profile_id=successor and a.rev=(body->>'expectedRev')::bigint
        and a.status='active' and (a.expires_at is null or a.expires_at>clock_timestamp())
        and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=clock_timestamp()))
    then raise exception 'Refresh team' using errcode='PT409'; end if;
  update eagle_team.members set role='Manager' where team_id=team and profile_id=successor;
  if not found then raise exception 'Refresh team' using errcode='PT409'; end if;
  update eagle_team.teams set owner_id=successor where id=team;
  insert into ops.audit_events(actor_id,target_id,action,reason_code,request_id)
    values(person,successor,'recoverTeam','team:'||team::text||':previous:'||previous::text,request);
  if not exists (select from iam.identity_at(clock_timestamp()) i join iam.accounts a on a.id=i.actor
    where i.actor=person and a.status='active' and a.role='owner' and (a.expires_at is null or a.expires_at>clock_timestamp()))
    then raise exception 'Session required' using errcode='PT401'; end if;
  return jsonb_build_object('teamId',team,'managerId',successor);
end $$;
revoke all on function iam.team_recovery(jsonb) from public, anon, authenticated, service_role, eagle_engine;
grant execute on function iam.team_recovery(jsonb) to eagle_api;
