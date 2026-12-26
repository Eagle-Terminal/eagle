create table eagle_team.journal_shares (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  team_id uuid not null references eagle_team.teams on delete cascade,
  publisher_id uuid not null references eagle_team.profiles on delete cascade,
  source_id text not null check (char_length(source_id) between 1 and 100),
  snapshot jsonb not null
);
create index eagle_team_journal_share_team on eagle_team.journal_shares (team_id);
create index eagle_team_journal_share_publisher on eagle_team.journal_shares (publisher_id);
alter table eagle_team.journal_shares enable row level security;
revoke all on eagle_team.journal_shares from public, anon, authenticated, service_role;

create function eagle_rpc.eagle_team_journal_shares(action text, team uuid, share uuid, snapshot jsonb, source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := eagle_team.actor();
  saved uuid;
begin
  perform 1 from eagle_team.members m
  where m.team_id = team and m.profile_id = viewer and m.role = 'Manager' for share;
  if not found then
    raise exception 'Team manager required' using errcode = '42501';
  end if;

  if action = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.snapshot->>'name', 'source', s.source_id,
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
      set snapshot = $4, publisher_id = viewer, source_id = source
      where s.team_id = team and s.id = share returning s.id into saved;
  end if;
  return to_jsonb(saved);
end;
$$;

create function public.eagle_team_journal_shares(action text, team uuid, share uuid, snapshot jsonb, source text) returns jsonb
language sql security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_journal_shares($1, $2, $3, $4, $5);
$$;
revoke all on function eagle_rpc.eagle_team_journal_shares(text,uuid,uuid,jsonb,text),
  public.eagle_team_journal_shares(text,uuid,uuid,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function eagle_rpc.eagle_team_journal_shares(text,uuid,uuid,jsonb,text),
  public.eagle_team_journal_shares(text,uuid,uuid,jsonb,text) to authenticated;

create schema eagle_guest;
revoke all on schema eagle_guest from public, anon, authenticated, service_role;
grant usage on schema eagle_guest to anon;

create function eagle_guest.journal_snapshot(link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select s.snapshot
  from eagle_team.journal_shares s
  join eagle_team.members m on m.team_id = s.team_id and m.profile_id = s.publisher_id
  join iam.accounts a on a.id = s.publisher_id
  join auth.users u on u.id = s.publisher_id
  where s.id = link and m.role = 'Manager' and a.status = 'active'
    and (a.expires_at is null or a.expires_at > now())
    and u.deleted_at is null and not u.is_anonymous and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now());
$$;
create function public.eagle_guest_journal(link uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select eagle_guest.journal_snapshot($1);
$$;
revoke all on function eagle_guest.journal_snapshot(uuid), public.eagle_guest_journal(uuid)
  from public, anon, authenticated, service_role;
grant execute on function eagle_guest.journal_snapshot(uuid), public.eagle_guest_journal(uuid) to anon;
