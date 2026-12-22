-- Empty homologation databases only. Every test identity and publication is rolled back.
begin;
set local plpgsql.check_asserts = on;
do $$
begin
  if exists (select from iam.accounts) or exists (select from auth.users) or exists (select from iam.invites)
    then raise exception 'An empty test environment is required'; end if;
end $$;

create function pg_temp.login(who text, session_owner text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated',
    'session_id', overlay(coalesce(session_owner,who) placing '1' from 1 for 1))::text, true);
end $$;

-- Use the actual invite triggers. The IAM approval state is varied below.
do $$
declare
  person uuid;
  address text;
begin
  for i in 1..5 loop
    person := ('00000000-0000-0000-0000-00000000000' || i)::uuid;
    address := 'team-' || i || '@example.invalid';
    insert into iam.invites(email_norm, expires_at) values(address, clock_timestamp()+interval '1 hour');
    insert into auth.users(id, email, email_confirmed_at, invited_at, is_anonymous)
      values(person, address, case when i <> 4 then now() end, clock_timestamp(), false);
    insert into auth.sessions(id,user_id,created_at)
      values(overlay(person::text placing '1' from 1 for 1)::uuid,person,clock_timestamp());
    insert into iam.accounts(id,status,approved_at)
      values (person, case when i = 5 then 'pending' else 'active' end, case when i <> 5 then now() end);
    update iam.invites set accepted_by=person, state='accepted', accepted_at=clock_timestamp()
      where email_norm = address;
  end loop;
end $$;
set constraints auth.eagle_auth_invite_only immediate;

set local role anon;
do $$
begin
  perform public.eagle_team_state();
  raise exception 'Anonymous request was allowed';
exception when insufficient_privilege then null;
end;
$$;
reset role;

set local role authenticated;
do $$
declare
  manager constant text := '00000000-0000-0000-0000-000000000001';
  analyst constant text := '00000000-0000-0000-0000-000000000002';
  outsider constant text := '00000000-0000-0000-0000-000000000003';
  unconfirmed constant text := '00000000-0000-0000-0000-000000000004';
  desk constant text := '00000000-0000-0000-0000-100000000001';
  report constant text := '00000000-0000-0000-0000-100000000002';
  message constant text := '00000000-0000-0000-0000-100000000003';
  global_message constant text := '00000000-0000-0000-0000-100000000004';
  thesis constant uuid := '00000000-0000-0000-0000-100000000005';
  team_room text := 'team:' || desk;
  direct_room text := 'direct:' || manager || ':' || analyst;
  state jsonb;
begin
  perform pg_temp.login(unconfirmed);
  begin
    perform public.eagle_team_set_username('Unconfirmed');
    raise exception 'Unconfirmed signup could claim a username';
  exception when insufficient_privilege then null;
  end;

  perform pg_temp.login(analyst);
  assert public.eagle_team_profile() is null, 'New account starts without a Team username';
  assert public.eagle_team_set_username('@Research.Analyst')->>'username' = 'Research.Analyst';

  perform pg_temp.login(outsider);
  begin
    perform public.eagle_team_set_username('RESEARCH.ANALYST');
    raise exception 'Case-insensitive duplicate username was allowed';
  exception when unique_violation then null;
  end;
  perform public.eagle_team_set_username('Observer');

  perform pg_temp.login(manager);
  perform public.eagle_team_set_username('Desk.Manager');
  assert public.eagle_team_find_username('@RESEARCH.ANALYST')->>'id' = analyst;
  assert public.eagle_team_command(jsonb_build_object('type', 'create', 'id', desk, 'name', 'Analysis desk'));
  assert public.eagle_team_command(jsonb_build_object('type', 'invite', 'teamId', desk, 'username', '@research.analyst', 'role', 'Analyst'));
  assert not public.eagle_team_command(jsonb_build_object('type', 'resolve', 'teamId', desk, 'profileId', analyst, 'accept', true)),
    'Invite acceptance belongs to the recipient';

  perform pg_temp.login(analyst);
  state := public.eagle_team_state();
  assert state->'teams'->0->'pending'->0->>'direction' = 'invite', 'Invite visible to the other account';
  assert public.eagle_team_command(jsonb_build_object('type', 'resolve', 'teamId', desk, 'profileId', analyst, 'accept', true));

  perform pg_temp.login(manager);
  assert public.eagle_team_command(jsonb_build_object('type', 'share', 'teamId', desk, 'id', report,
    'content', jsonb_build_object('kind', 'note', 'title', 'Restricted', 'text', 'Private metric')));
  assert public.eagle_team_command(jsonb_build_object('type', 'send', 'room', direct_room, 'id', message, 'text', 'Private message',
    'senderId', outsider, 'sentAt', 0));
  assert public.eagle_team_command(jsonb_build_object('type', 'send', 'room', 'global', 'id', global_message, 'text', 'Global message'));

  perform pg_temp.login(analyst);
  assert jsonb_array_length(public.eagle_team_state()->'teams'->0->'library') = 0, 'Unshared note omitted on the server';
  assert not public.eagle_team_command(jsonb_build_object('type', 'access', 'teamId', desk, 'id', report,
    'audience', '{"everyone":true,"roles":[],"people":[]}'::jsonb)), 'Analyst cannot modify access';
  assert public.eagle_team_messages(direct_room)->0->>'text' = 'Private message';
  assert public.eagle_team_messages(direct_room)->0->>'senderId' = manager, 'Author comes from the authenticated account';
  assert (public.eagle_team_messages(direct_room)->0->>'sentAt')::bigint > 0;
  assert public.eagle_team_state()->'contacts'->>0 = manager, 'Private chat appears in recipient inbox';

  perform pg_temp.login(outsider);
  assert jsonb_array_length(public.eagle_team_state()->'teams'->0->'members') = 0;
  assert jsonb_array_length(public.eagle_team_state()->'contacts') = 0;
  assert public.eagle_team_messages('global')->0->>'text' = 'Global message';
  begin
    perform public.eagle_team_messages(direct_room);
    raise exception 'Unrelated account read the private chat';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.eagle_team_messages(team_room);
    raise exception 'Non-member account read the team chat';
  exception when insufficient_privilege then null;
  end;

  perform pg_temp.login(manager);
  assert public.eagle_team_command(jsonb_build_object('type', 'access', 'teamId', desk, 'id', report,
    'audience', '{"everyone":false,"roles":["Analyst"],"people":[]}'::jsonb));
  perform public.eagle_team_set_username('Renamed.Manager');
  perform pg_temp.login(analyst);
  assert public.eagle_team_state()->'teams'->0->'library'->0->'content'->>'text' = 'Private metric';
  assert public.eagle_team_messages(direct_room)->0->>'senderUsername' = 'Renamed.Manager', 'Username change preserves conversation';

  perform pg_temp.login(manager);
  assert public.eagle_team_command(jsonb_build_object('type', 'access', 'teamId', desk, 'id', report,
    'audience', '{"everyone":false,"roles":[],"people":[]}'::jsonb));
  perform pg_temp.login(analyst);
  assert jsonb_array_length(public.eagle_team_state()->'teams'->0->'library') = 0, 'Revoked note omitted';

  assert public.eagle_team_command(jsonb_build_object('type', 'share', 'teamId', desk,
    'id', thesis, 'content', '{"kind":"thesis","title":"Thesis","text":"{}"}'::jsonb));

  perform pg_temp.login(manager);
  assert public.eagle_team_state()->'teams'->0->'library' @> jsonb_build_array(jsonb_build_object('id', thesis, 'ownerId', analyst)),
    'The manager sees the analyst’s shared thesis';
  assert public.eagle_team_thesis_reviews(thesis, 'Approved', 'Reviewed as manager')->0->>'actor' = '@Renamed.Manager';

  perform pg_temp.login(analyst);
  assert public.eagle_team_thesis_reviews(thesis)->0->>'action' = 'Approved', 'The thesis author sees the manager’s review';
  begin
    perform public.eagle_team_thesis_reviews(thesis, 'Declined', 'Analyst review');
    raise exception 'Analyst recorded a manager decision';
  exception when insufficient_privilege then null;
  end;

  perform pg_temp.login(outsider);
  assert jsonb_array_length(public.eagle_team_state()->'teams'->0->'library') = 0;
  begin
    perform public.eagle_team_thesis_reviews(thesis);
    raise exception 'A non-member read the thesis audit';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
create function pg_temp.denied(stmt text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'Unexpected access to %',stmt;
exception when insufficient_privilege then null;
end $$;

create function pg_temp.check_blocked() returns void language plpgsql as $$
begin
  perform pg_temp.denied('select public.eagle_team_profile()');
  perform pg_temp.denied('select public.eagle_team_set_username(''Nobody'')');
  perform pg_temp.denied('select public.eagle_team_find_username(''Observer'')');
  perform pg_temp.denied('select public.eagle_team_messages(''global'')');
  perform pg_temp.denied('select public.eagle_team_state()');
  perform pg_temp.denied('select public.eagle_team_command(''{}''::jsonb)');
  perform pg_temp.denied('select public.eagle_team_thesis_reviews(''00000000-0000-0000-0000-100000000005'')');
  perform pg_temp.denied('select public.eagle_team_journal_shares(''list'',''00000000-0000-0000-0000-100000000001'',null,null,null)');
  perform pg_temp.denied('select * from public.library_publish(''blocked'',''Panel'',false,0,''{}'',''source'')');
  perform pg_temp.denied('select * from public.library_counts()');
  perform pg_temp.denied('select * from public.library_my_projects()');
  perform pg_temp.denied('select * from public.library_publications');
  perform pg_temp.denied('select * from public.library_releases');
  perform pg_temp.denied('select * from public.library_comments');
  perform pg_temp.denied('select * from public.library_sources');
  perform pg_temp.denied('insert into public.library_favorites(publication_id) values (gen_random_uuid())');
end $$;

set local role authenticated;
do $$
declare
  manager constant text := '00000000-0000-0000-0000-000000000001';
  analyst constant text := '00000000-0000-0000-0000-000000000002';
  desk constant uuid := '00000000-0000-0000-0000-100000000001';
  snapshot constant jsonb := '{"name":"Client Journal","theme":"golden-hour","panels":[{"id":"p","kind":"journal-trades","x":0,"y":0,"w":36,"h":36}],"data":{}}';
  link uuid;
begin
  perform pg_temp.login(manager);
  begin
    perform public.eagle_team_journal_shares('publish', desk, null,
      jsonb_set(snapshot, '{panels,0,kind}', '"watchlist"'), 'journal');
    raise exception 'An unsupported app was published';
  exception when invalid_parameter_value then null;
  end;
  link := (public.eagle_team_journal_shares('publish', desk, null, snapshot, 'journal') #>> '{}')::uuid;
  assert public.eagle_team_journal_shares('list', desk, null, null, null)->0->>'source' = 'journal';
  perform set_config('eagle.test_guest_link', link::text, true);

  perform pg_temp.login(analyst);
  perform pg_temp.denied(format('select public.eagle_team_journal_shares(''list'',%L,null,null,null)', desk));
  perform pg_temp.denied(format('select public.eagle_team_journal_shares(''publish'',%L,null,%L,''journal'')', desk, snapshot));
  perform pg_temp.denied(format('select public.eagle_team_journal_shares(''revoke'',%L,%L,null,null)', desk, link));
end $$;
reset role;
set local role anon;
do $$
begin
  assert public.eagle_guest_journal(current_setting('eagle.test_guest_link')::uuid)->>'name' = 'Client Journal';
  assert public.eagle_guest_journal(current_setting('eagle.test_guest_link')::uuid)->'source' is null;
  assert public.eagle_guest_journal('00000000-0000-0000-0000-000000000001') is null;
  perform pg_temp.denied('select * from eagle_team.journal_shares');
  perform pg_temp.denied('select public.eagle_team_journal_shares(''list'',''00000000-0000-0000-0000-100000000001'',null,null,null)');
end $$;
reset role;
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000001');
do $$
begin
  assert public.eagle_team_journal_shares('revoke','00000000-0000-0000-0000-100000000001',
    current_setting('eagle.test_guest_link')::uuid,null,null) = 'true'::jsonb;
end $$;
reset role;
set local role anon;
do $$
begin
  assert public.eagle_guest_journal(current_setting('eagle.test_guest_link')::uuid) is null;
end $$;
reset role;

set local role authenticated;
do $$
declare
  manager constant text := '00000000-0000-0000-0000-000000000001';
  analyst constant text := '00000000-0000-0000-0000-000000000002';
  draft constant jsonb := '{"name":"Test","description":"Example","section":"RESEARCH"}';
  private_id uuid;
  open_id uuid;
begin
  perform pg_temp.login(manager);
  select publication_id into strict private_id from public.library_publish('hidden','Panel',true,0,draft,'private');
  select publication_id into strict open_id from public.library_publish('open','Indicator',false,0,draft,'open');
  assert (select count(*)=2 from public.library_my_projects());
  assert (select count(*)=2 from public.library_sources);
  assert (select revision=2 from public.library_publish('hidden','Panel',true,1,draft,'revision'));
  begin
    perform public.library_publish('hidden','Panel',true,1,draft,'stale');
    raise exception 'Stale release was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Publication changed' then raise; end if;
  end;

  perform pg_temp.login(analyst);
  assert (select count(*)=2 from public.library_publications);
  assert (select count(*)=3 from public.library_releases);
  assert (select count(*)=1 and bool_and(publication_id=open_id) from public.library_sources);
  assert not exists (select from public.library_my_projects());
  perform pg_temp.denied('select * from eagle_private.library_projects');
  perform pg_temp.denied('select * from eagle_team.messages');
  perform pg_temp.denied('select * from iam.accounts');
  perform pg_temp.denied('update public.library_sources set source=''rewritten''');
  perform pg_temp.denied(format('insert into public.library_favorites(user_id,publication_id) values (%L,%L)',manager,private_id));
  insert into public.library_installs(publication_id,revision,local_name,section) values(private_id,1,'My copy','RESEARCH');
  insert into public.library_favorites(publication_id) values(private_id);
  insert into public.library_comments(publication_id,body) values(private_id,'Example');
  insert into public.library_follows(author_id) values(manager::uuid);

  perform pg_temp.login(manager);
  assert not exists (select from public.library_favorites);
  assert not exists (select from public.library_installs);
  assert not exists (select from public.library_follows);
  assert (select installs=1 and stars=1 from public.library_counts() where publication_id=private_id);
  delete from public.library_comments;
  assert not found, 'A different account could delete comments';
  perform pg_temp.login(analyst);
  assert (select revision=1 from public.library_installs), 'Install should be pinned to the chosen revision';
  perform pg_temp.login(manager, analyst);
  perform pg_temp.check_blocked(); -- Valid user and session, different owners.
  perform set_config('request.jwt.claims', jsonb_build_object('sub',manager,'role','authenticated')::text,true);
  perform pg_temp.check_blocked(); -- No session ID.
  perform pg_temp.login('00000000-0000-0000-0000-000000000005');
  perform pg_temp.check_blocked(); -- Pending, even with confirmed email.
end $$;

-- Existing profiles and previous activity never bypass a change of access.
reset role;
update iam.accounts set status='suspended' where id='00000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000001');
select pg_temp.check_blocked();
reset role;
update iam.accounts set status='active' where id='00000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.check_blocked(); -- Reinstatement requires a fresh session.
reset role;
update iam.accounts set status='revoked' where id='00000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000002');
select pg_temp.check_blocked();
reset role;
update iam.accounts set expires_at=now()-interval '1 minute' where id='00000000-0000-0000-0000-000000000003';
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000003');
select pg_temp.check_blocked();
reset role;
update iam.accounts set expires_at=null where id='00000000-0000-0000-0000-000000000003';
delete from auth.sessions where user_id='00000000-0000-0000-0000-000000000003';
set local role authenticated;
select pg_temp.check_blocked();
reset role;

rollback;
