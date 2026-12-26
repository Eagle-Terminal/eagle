-- Empty disposable database only. All identities and snapshots are rolled back.
begin isolation level read committed;
set local plpgsql.check_asserts = on;
do $$
begin
  if exists (select from iam.accounts) or exists (select from auth.users)
    then raise exception 'An empty test environment is required'; end if;
end $$;

create function pg_temp.login(who text, sid text default null) returns void language plpgsql as $$
declare person text := '10000000-0000-4000-8000-00000000000'||who;
  session text := coalesce(sid,'20000000-0000-4000-8000-00000000000'||who);
begin
  perform set_config('eagle.actor_id',person,true),set_config('eagle.session_id',session,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',person,'role','authenticated','session_id',session)::text,true);
end $$;
create function pg_temp.admin(verb text, revision integer) returns void language plpgsql as $$
begin
  perform pg_temp.login('1');
  set local role eagle_api;
  perform iam.command(jsonb_build_object('action',verb,'targetId','10000000-0000-4000-8000-000000000002',
    'expectedRev',revision,'commandId',gen_random_uuid()));
  reset role;
end $$;

do $$
declare person uuid;
begin
  for i in 1..4 loop
    person := ('10000000-0000-4000-8000-00000000000'||i)::uuid;
    insert into auth.users(id,email,email_confirmed_at,is_anonymous)
      values(person,'member'||i||'@example.invalid',now(),false);
    insert into auth.sessions(id,user_id,created_at)
      values(('20000000-0000-4000-8000-00000000000'||i)::uuid,person,clock_timestamp());
    insert into iam.accounts(id,status,role,approved_at)
      values(person,'active',case i when 1 then 'owner' when 4 then 'admin' else 'member' end,now());
    insert into eagle_team.profiles(id,username) values(person,'member'||i);
    insert into ops.sync_heads(owner_id) values(person);
  end loop;
  assert not has_function_privilege('authenticated','iam.team_recovery(jsonb)','EXECUTE');
  assert not has_function_privilege('anon','iam.team_recovery(jsonb)','EXECUTE');
end $$;

select pg_temp.login('2');
set local role authenticated;
select public.eagle_team_command('{"type":"create","id":"00000000-0000-4000-8000-000000000001","name":"Research"}');
reset role;
insert into eagle_team.members values ('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','Analyst');

create function pg_temp.publish(existing uuid default null) returns uuid language sql as $$
  select (public.eagle_team_journal_shares('publish','00000000-0000-4000-8000-000000000001',existing,
    '{"name":"Report","theme":"dark","panels":[{"id":"p","kind":"journal-trades","x":0,"y":0,"w":36,"h":36}],"data":{}}',
    'journal')#>>'{}')::uuid
$$;
set local role authenticated;
select set_config('fixture.original',pg_temp.publish()::text,true);
reset role;
set local role anon;
do $$ begin
  assert public.eagle_guest_journal(current_setting('fixture.original')::uuid)->>'name'='Report';
end $$;
reset role;

select pg_temp.admin('suspend',1);
set local role eagle_api;
do $$ begin
  assert iam.team_recovery('{"action":"listAccounts"}')='[]'::jsonb, 'A temporary suspension never transfers a team';
end $$;
reset role;
select pg_temp.admin('approve',2);
insert into auth.sessions(id,user_id,created_at)
  values ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',clock_timestamp());
select pg_temp.login('2','30000000-0000-4000-8000-000000000002');
set local role authenticated;
do $$
declare saved jsonb; retired uuid; fresh uuid;
begin
  saved := public.eagle_team_journal_shares('list','00000000-0000-4000-8000-000000000001',null,null,null)->0;
  retired := (saved->>'id')::uuid;
  assert (saved->>'disabled')::boolean and saved->>'name'='Report';
  assert retired <> current_setting('fixture.original')::uuid;
  assert pg_temp.publish(current_setting('fixture.original')::uuid) is null, 'Stale forms must not restore a link';
  fresh := pg_temp.publish(retired);
  assert fresh<>retired;
  perform set_config('fixture.retired',retired::text,true),set_config('fixture.fresh',fresh::text,true);
end $$;
reset role;
set local role anon;
do $$ begin
  assert public.eagle_guest_journal(current_setting('fixture.original')::uuid) is null;
  assert public.eagle_guest_journal(current_setting('fixture.retired')::uuid) is null;
  assert public.eagle_guest_journal(current_setting('fixture.fresh')::uuid) is not null;
end $$;
reset role;

select pg_temp.admin('revoke',3);
select set_config('fixture.command',jsonb_build_object('action','recoverTeam',
  'teamId','00000000-0000-4000-8000-000000000001','previousOwnerId','10000000-0000-4000-8000-000000000002',
  'targetId','10000000-0000-4000-8000-000000000003','expectedRev',1,'commandId',gen_random_uuid())::text,true);
select pg_temp.login('4');
set local role eagle_api;
do $$ begin
  begin
    perform iam.team_recovery(current_setting('fixture.command')::jsonb);
    raise exception 'An admin took over a team';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.login('1');
do $$
declare cmd jsonb := current_setting('fixture.command')::jsonb; candidate jsonb;
begin
  assert iam.team_recovery('{"action":"listAccounts"}')#>'{0,candidates}'=jsonb_build_array(cmd->>'targetId');
  begin
    perform iam.team_recovery(cmd||'{"targetId":"10000000-0000-4000-8000-000000000001"}'::jsonb);
    raise exception 'Self-assignment';
  exception when insufficient_privilege then null; end;
  foreach candidate in array array['{"expectedRev":99}'::jsonb,'{"targetId":"10000000-0000-4000-8000-000000000004"}'::jsonb] loop
    begin
      perform iam.team_recovery(cmd||candidate);
      raise exception 'Stale or non-member succession';
    exception when sqlstate 'PT409' then null; end;
  end loop;
  assert iam.team_recovery(cmd)->>'managerId'=cmd->>'targetId';
  assert iam.team_recovery('{"action":"listAccounts"}')='[]'::jsonb;
  begin
    perform iam.team_recovery(cmd);
    raise exception 'Replay';
  exception when sqlstate 'PT409' then null; end;
end $$;
reset role;
do $$
declare successor uuid := '10000000-0000-4000-8000-000000000003';
begin
  assert (select owner_id=successor from eagle_team.teams);
  assert (select role='Manager' from eagle_team.members where profile_id=successor);
  assert (select role='member' and status='active' from iam.accounts where id=successor);
  assert (select count(*)=1 from ops.audit_events where action='recoverTeam' and target_id=successor);
  assert (select disabled and snapshot->>'name'='Report' from eagle_team.journal_shares);
end $$;
select pg_temp.login('3');
set local role authenticated;
select set_config('fixture.manager',pg_temp.publish()::text,true);
reset role;
update eagle_team.members set role='Analyst' where profile_id='10000000-0000-4000-8000-000000000003';
update eagle_team.members set role='Manager' where profile_id='10000000-0000-4000-8000-000000000003';
set local role anon;
do $$ begin
  assert public.eagle_guest_journal(current_setting('fixture.fresh')::uuid) is null;
  assert public.eagle_guest_journal(current_setting('fixture.manager')::uuid) is null;
end $$;
reset role;
rollback;
