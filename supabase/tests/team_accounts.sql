begin;

insert into auth.users (id, email, email_confirmed_at, is_anonymous) values
  ('00000000-0000-0000-0000-000000000001', 'manager@example.test', now(), false),
  ('00000000-0000-0000-0000-000000000002', 'analyst@example.test', now(), false),
  ('00000000-0000-0000-0000-000000000003', 'other@example.test', now(), false),
  ('00000000-0000-0000-0000-000000000004', 'unconfirmed@example.test', null, false);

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
  perform set_config('request.jwt.claim.sub', unconfirmed, true);
  begin
    perform public.eagle_team_set_username('Unconfirmed');
    raise exception 'Unconfirmed signup could claim a username';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', analyst, true);
  assert public.eagle_team_profile() is null, 'New account starts without a Team username';
  assert public.eagle_team_set_username('@Research.Analyst')->>'username' = 'Research.Analyst';

  perform set_config('request.jwt.claim.sub', outsider, true);
  begin
    perform public.eagle_team_set_username('RESEARCH.ANALYST');
    raise exception 'Case-insensitive duplicate username was allowed';
  exception when unique_violation then null;
  end;
  perform public.eagle_team_set_username('Observer');

  perform set_config('request.jwt.claim.sub', manager, true);
  perform public.eagle_team_set_username('Desk.Manager');
  assert public.eagle_team_find_username('@RESEARCH.ANALYST')->>'id' = analyst;
  assert public.eagle_team_command(jsonb_build_object('type', 'create', 'id', desk, 'name', 'Analysis desk'));
  assert public.eagle_team_command(jsonb_build_object('type', 'invite', 'teamId', desk, 'username', '@research.analyst', 'role', 'Analyst'));
  assert not public.eagle_team_command(jsonb_build_object('type', 'resolve', 'teamId', desk, 'profileId', analyst, 'accept', true)),
    'Invite acceptance belongs to the recipient';

  perform set_config('request.jwt.claim.sub', analyst, true);
  state := public.eagle_team_state();
  assert state->'teams'->0->'pending'->0->>'direction' = 'invite', 'Invite visible to the other account';
  assert public.eagle_team_command(jsonb_build_object('type', 'resolve', 'teamId', desk, 'profileId', analyst, 'accept', true));

  perform set_config('request.jwt.claim.sub', manager, true);
  assert public.eagle_team_command(jsonb_build_object('type', 'share', 'teamId', desk, 'id', report,
    'content', jsonb_build_object('kind', 'note', 'title', 'Restricted', 'text', 'Private metric')));
  assert public.eagle_team_command(jsonb_build_object('type', 'send', 'room', direct_room, 'id', message, 'text', 'Private message',
    'senderId', outsider, 'sentAt', 0));
  assert public.eagle_team_command(jsonb_build_object('type', 'send', 'room', 'global', 'id', global_message, 'text', 'Global message'));

  perform set_config('request.jwt.claim.sub', analyst, true);
  assert jsonb_array_length(public.eagle_team_state()->'teams'->0->'library') = 0, 'Unshared note omitted on the server';
  assert not public.eagle_team_command(jsonb_build_object('type', 'access', 'teamId', desk, 'id', report,
    'audience', '{"everyone":true,"roles":[],"people":[]}'::jsonb)), 'Analyst cannot modify access';
  assert public.eagle_team_messages(direct_room)->0->>'text' = 'Private message';
  assert public.eagle_team_messages(direct_room)->0->>'senderId' = manager, 'Author comes from the authenticated account';
  assert (public.eagle_team_messages(direct_room)->0->>'sentAt')::bigint > 0;
  assert public.eagle_team_state()->'contacts'->>0 = manager, 'Private chat appears in recipient inbox';

  perform set_config('request.jwt.claim.sub', outsider, true);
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

  perform set_config('request.jwt.claim.sub', manager, true);
  assert public.eagle_team_command(jsonb_build_object('type', 'access', 'teamId', desk, 'id', report,
    'audience', '{"everyone":false,"roles":["Analyst"],"people":[]}'::jsonb));
  perform public.eagle_team_set_username('Renamed.Manager');
  perform set_config('request.jwt.claim.sub', analyst, true);
  assert public.eagle_team_state()->'teams'->0->'library'->0->'content'->>'text' = 'Private metric';
  assert public.eagle_team_messages(direct_room)->0->>'senderUsername' = 'Renamed.Manager', 'Username change preserves conversation';

  perform set_config('request.jwt.claim.sub', manager, true);
  assert public.eagle_team_command(jsonb_build_object('type', 'access', 'teamId', desk, 'id', report,
    'audience', '{"everyone":false,"roles":[],"people":[]}'::jsonb));
  perform set_config('request.jwt.claim.sub', analyst, true);
  assert jsonb_array_length(public.eagle_team_state()->'teams'->0->'library') = 0, 'Revoked note omitted';

  assert public.eagle_team_command(jsonb_build_object('type', 'share', 'teamId', desk,
    'id', thesis, 'content', '{"kind":"thesis","title":"Thesis","text":"{}"}'::jsonb));

  perform set_config('request.jwt.claim.sub', manager, true);
  assert public.eagle_team_state()->'teams'->0->'library' @> jsonb_build_array(jsonb_build_object('id', thesis, 'ownerId', analyst)),
    'The manager sees the analyst’s shared thesis';
  assert public.eagle_team_thesis_reviews(thesis, 'Approved', 'Reviewed as manager')->0->>'actor' = '@Renamed.Manager';

  perform set_config('request.jwt.claim.sub', analyst, true);
  assert public.eagle_team_thesis_reviews(thesis)->0->>'action' = 'Approved', 'The thesis author sees the manager’s review';
  begin
    perform public.eagle_team_thesis_reviews(thesis, 'Declined', 'Analyst review');
    raise exception 'Analyst recorded a manager decision';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', outsider, true);
  assert jsonb_array_length(public.eagle_team_state()->'teams'->0->'library') = 0;
  begin
    perform public.eagle_team_thesis_reviews(thesis);
    raise exception 'A non-member read the thesis audit';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
