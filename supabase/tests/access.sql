-- Run as the migration owner on a fresh isolated database. All fixtures roll back.
begin;
do $$
begin
  if exists (select from iam.accounts) or exists(select from auth.users) or exists(select from iam.invites)
    then raise exception 'An empty test environment is required'; end if;
end $$;

create function pg_temp.check_ok(value boolean, label text) returns void language plpgsql as $$
begin if value is not true then raise exception 'FAIL %',label; end if; end $$;
create function pg_temp.expect_error(stmt text, wanted text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if sqlstate=wanted then return; end if;
    raise;
  end;
  raise exception 'Expected % for %',wanted,stmt;
end $$;
create function pg_temp.login(who text) returns void language plpgsql as $$
begin
  perform set_config('eagle.actor_id','10000000-0000-4000-8000-00000000000'||who,true);
  perform set_config('eagle.session_id','20000000-0000-4000-8000-00000000000'||who,true);
end $$;
create function pg_temp.register(who text) returns void language plpgsql as $$
declare uid uuid:=('10000000-0000-4000-8000-00000000000'||who)::uuid;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    values (uid,'eagle-'||who||'@example.invalid',now(),'{"role":"owner"}');
  insert into auth.sessions(id,user_id,created_at) values(('20000000-0000-4000-8000-00000000000'||who)::uuid,uid,clock_timestamp());
end $$;
-- Open sign-up: no reservation exists. invited_at stays null.
select pg_temp.register('1');
select pg_temp.expect_error('select iam.bootstrap_owner(''10000000-0000-4000-8000-000000000001'')','PT409');
set local role eagle_api;
select pg_temp.check_ok(not iam.can_access(),'no session');
select pg_temp.expect_error('select iam.access_state()','PT401');
select pg_temp.login('1');
select pg_temp.check_ok(iam.access_state()#>>'{account,status}'='uninvited','not registered yet');
select pg_temp.expect_error('select * from iam.accounts','42501');
select pg_temp.expect_error('select * from iam.identity_at(clock_timestamp())','42501');
select pg_temp.expect_error('select iam.bootstrap_owner(''10000000-0000-4000-8000-000000000001'')','42501');
select pg_temp.expect_error('select * from iam.directory()','42501');
select iam.command('{"action":"register","role":"owner","status":"active","commandId":"40000000-0000-4000-8000-000000000001"}');
select pg_temp.check_ok(iam.command('{"action":"register","role":"owner","status":"active","commandId":"40000000-0000-4000-8000-000000000001"}')->>'status'='pending','registration retry is idempotent');
select pg_temp.expect_error('select iam.command(''{"action":"register","commandId":"40000000-0000-4000-8000-000000000011"}'')','PT409');
select pg_temp.check_ok(not iam.can_access() and iam.access_state()#>>'{account,role}'='member','neither metadata nor the request can set role or status');
select pg_temp.expect_error('select iam.command(''{"action":"listAccounts"}'')','42501');
reset role;
select iam.bootstrap_owner('10000000-0000-4000-8000-000000000001');
select pg_temp.expect_error('select iam.bootstrap_owner(''10000000-0000-4000-8000-000000000001'')','42501');
set local role eagle_api;
select pg_temp.check_ok(iam.can_access(),'owner active');
select iam.command('{"action":"invite","email":"EAGLE-2@example.invalid","commandId":"40000000-0000-4000-8000-000000000002"}');
select iam.command('{"action":"invite","email":"EAGLE-2@example.invalid","commandId":"40000000-0000-4000-8000-000000000002"}');
select pg_temp.check_ok(jsonb_array_length(iam.command('{"action":"listInvites"}'))=1,'invite retry is idempotent');
reset role;
select pg_temp.register('2');
set local role eagle_api;
select pg_temp.login('2');
-- The verb sent by clients released before open registration.
select iam.command('{"action":"acceptInvite","commandId":"40000000-0000-4000-8000-000000000003"}');
select pg_temp.check_ok(not iam.can_access() and iam.access_state()->'profile'='null'::jsonb,'a reservation does not skip approval');
select pg_temp.login('1');
select iam.command('{"action":"approve","commandId":"40000000-0000-4000-8000-000000000004","targetId":"10000000-0000-4000-8000-000000000002","expectedRev":1}');
select pg_temp.login('2');
select pg_temp.check_ok(iam.can_access(),'member active');
-- Access to the aggregate is separate from permission to submit a signal.
select pg_temp.expect_error('select * from ops.monitor_signals','42501');
select pg_temp.expect_error('select iam.monitor_read()','42501');
select pg_temp.check_ok(iam.monitor_record('[{"source":"stocks","panel":"chart","origin":"panel","state":"ok"}]'),'delivery');
select pg_temp.check_ok(iam.monitor_record('[{"source":"stocks","panel":"chart","origin":"panel","state":"error"}]'),'failed delivery');
select pg_temp.login('1');
select pg_temp.check_ok(jsonb_array_length(iam.monitor_read())=1
  and iam.monitor_read()#>>'{0,state}'='error' and iam.monitor_read()#>'{0,success}' is not null
  and iam.monitor_read()#>'{0,failure}' is not null,'owner sees last signal and transitions');
select pg_temp.check_ok(iam.monitor_record('[{"source":"stocks","panel":"chart","origin":"panel","state":"ok","ageMs":60000}]')
  ,'a delayed tab can submit an older batch');
select pg_temp.check_ok(iam.monitor_read()#>>'{0,state}'='error','the older success cannot replace the failure');
select pg_temp.check_ok(iam.monitor_record('[{"source":"stocks","panel":"chart","origin":"panel","state":"ok","ageMs":0,"failureAgeMs":1000}]')
  ,'a recovery and its incident can share one delivery');
select pg_temp.check_ok(iam.monitor_read()#>>'{0,state}'='ok' and iam.monitor_read()#>'{0,failure}' is not null,
  'recovery does not erase the incident');
select pg_temp.login('2');
select pg_temp.expect_error('select iam.command(''{"action":"listAccounts"}'')','42501');
do $$
declare snapshot jsonb:=iam.access_state(); card jsonb; out1 jsonb; sync_data jsonb;
begin
  card:=jsonb_build_object('action','updateProfile','commandId',gen_random_uuid(),'generation',snapshot#>>'{sync,generation}',
    'expectedRev',1,'displayName','Private name','country','PT','targetId','10000000-0000-4000-8000-000000000001');
  out1:=iam.command(card);
  perform pg_temp.check_ok(out1=iam.command(card) and (out1->>'rev')::int=2,'profile retry');
  perform pg_temp.check_ok(iam.access_state()#>>'{profile,displayName}'='Private name','profile saved for current user');
  perform pg_temp.expect_error(format('select iam.command(%L)',card||'{"displayName":"new"}'::jsonb),'PT409');
  perform pg_temp.expect_error(format('select iam.command(%L)',card||jsonb_build_object('commandId',gen_random_uuid())),'PT409');
  sync_data:=iam.command(jsonb_build_object('action','changes','generation',snapshot#>>'{sync,generation}','cursor',2));
  perform pg_temp.check_ok(jsonb_array_length(sync_data->'batches')=1 and sync_data#>>'{state,sync,cursor}'='3','delta');
  perform pg_temp.check_ok(iam.command('{"action":"changes","cursor":1}')->>'reset'='true','unknown generation');
end $$;
savepoint missing_batch;
reset role;
delete from ops.changes where owner_id='10000000-0000-4000-8000-000000000002' and cursor=2;
set local role eagle_api;
do $$
declare snapshot jsonb:=iam.access_state(); delta jsonb;
begin
  delta:=iam.command(jsonb_build_object('action','changes','generation',snapshot#>>'{sync,generation}','cursor',0));
  perform pg_temp.check_ok(delta->>'reset'='true' and delta->'batches'='[]'::jsonb
    and delta->'state'=snapshot,'missing intermediate change requires a complete reset');
end $$;
rollback to savepoint missing_batch;
select pg_temp.login('1');
select pg_temp.check_ok(iam.access_state()#>>'{profile,displayName}'='Eagle','owner cannot read member profile');
select pg_temp.expect_error('select iam.command(''{"action":"suspend","targetId":"10000000-0000-4000-8000-000000000001","commandId":"40000000-0000-4000-8000-000000000005","expectedRev":2}'')','42501');
select pg_temp.login('1');
set local role eagle_api;
select iam.command('{"action":"setRole","role":"admin","targetId":"10000000-0000-4000-8000-000000000002","expectedRev":2,"commandId":"40000000-0000-4000-8000-000000000020"}');
select pg_temp.login('2');
select pg_temp.expect_error('select iam.command(''{"action":"setRole","role":"member","targetId":"10000000-0000-4000-8000-000000000001","commandId":"40000000-0000-4000-8000-000000000021","expectedRev":2}'')','42501');
-- No command from an administrator can reach the only owner, whatever the revision.
do $$
declare change jsonb; revision bigint;
begin
  foreach change in array array['{"action":"suspend"}','{"action":"revoke"}','{"action":"approve"}','{"action":"setRole","role":"member"}',
      '{"action":"setRole","role":"admin"}']::jsonb[] loop
    for revision in 1..3 loop
      begin
        perform iam.command(change||jsonb_build_object('targetId','10000000-0000-4000-8000-000000000001','commandId',gen_random_uuid(),'expectedRev',revision));
        raise exception 'FAIL administrator changed the owner with %',change;
      exception when insufficient_privilege or sqlstate 'PT409' then null;
      end;
    end loop;
  end loop;
  perform pg_temp.expect_error('select iam.command(''{"action":"revoke","targetId":"10000000-0000-4000-8000-000000000001","commandId":"40000000-0000-4000-8000-000000000061","expectedRev":2}'')','42501');
  perform pg_temp.expect_error('select iam.command(''{"action":"suspend","targetId":"10000000-0000-4000-8000-000000000001","commandId":"40000000-0000-4000-8000-000000000062","expectedRev":2}'')','42501');
  perform pg_temp.expect_error('select iam.command(''{"action":"setRole","role":"owner","targetId":"10000000-0000-4000-8000-000000000002","commandId":"40000000-0000-4000-8000-000000000063","expectedRev":3}'')','42501');
end $$;
select pg_temp.check_ok(jsonb_array_length(iam.command('{"action":"listAccounts"}'))=2,'admin sees access roster');
select pg_temp.login('1');
select iam.command('{"action":"setRole","role":"member","targetId":"10000000-0000-4000-8000-000000000002","expectedRev":3,"commandId":"40000000-0000-4000-8000-000000000022"}');
do $$
declare inv jsonb;
begin
  inv:=iam.command('{"action":"invite","email":"eagle-3@example.invalid","commandId":"40000000-0000-4000-8000-000000000023"}');
  perform iam.command(jsonb_build_object('action','cancelInvite','targetId',inv->>'id','commandId',gen_random_uuid(),'expectedRev',1));
end $$;
reset role;
select pg_temp.check_ok((select count(*)=2 from ops.audit_events e join iam.invites i on i.id=e.invite_id
  where i.email_norm='eagle-3@example.invalid' and e.action in ('invite','cancelInvite')), 'invite and cancellation share an audit ID');
select pg_temp.check_ok((select count(*)=2 from ops.audit_events where action='register' and actor_id=target_id),'each registration is audited');
select pg_temp.check_ok((select count(*)=2 from ops.audit_events where action='setRole'
  and ((role_before='member' and role_after='admin') or (role_before='admin' and role_after='member'))),
  'audit includes both sides of each role change');

-- Open registration, the administrative list and rejection.
savepoint open_registration;
select pg_temp.register('4'),pg_temp.register('5'),pg_temp.register('6'),pg_temp.register('7'),pg_temp.register('8');
update auth.users set email_confirmed_at=null where id='10000000-0000-4000-8000-000000000004';
update auth.users set is_anonymous=true where id='10000000-0000-4000-8000-000000000007';
update auth.users set banned_until=now()+interval '1 day' where id='10000000-0000-4000-8000-000000000008';
insert into eagle_team.profiles(id,username) values ('10000000-0000-4000-8000-000000000002','second.member');
-- A duplicated historical acceptance must not duplicate a person in the list.
insert into iam.invites(email_norm,invited_by,expires_at,state,accepted_by,accepted_at)
  select 'old-'||n||'@example.invalid','10000000-0000-4000-8000-000000000001',now(),'accepted',
    '10000000-0000-4000-8000-000000000002',now()-n*interval '1 day' from generate_series(1,2) n;
set local role eagle_api;
do $$
declare who text;
begin
  foreach who in array array['4','7','8'] loop
    perform pg_temp.login(who);
    perform pg_temp.expect_error('select iam.access_state()','PT401');
    perform pg_temp.expect_error('select iam.command(jsonb_build_object(''action'',''register'',''commandId'',gen_random_uuid()))','PT401');
  end loop;
  foreach who in array array['5','6'] loop
    perform pg_temp.login(who);
    perform iam.command(jsonb_build_object('action','register','commandId',gen_random_uuid()));
    perform pg_temp.check_ok(not iam.can_access(),'new account waits for approval');
    perform pg_temp.expect_error('select iam.command(''{"action":"listAccounts"}'')','42501');
    perform pg_temp.expect_error('select iam.command(''{"action":"approve","targetId":"10000000-0000-4000-8000-000000000005","expectedRev":1,"commandId":"40000000-0000-4000-8000-000000000050"}'')','42501');
  end loop;
end $$;
select pg_temp.login('1');
do $$
declare roster jsonb:=iam.command('{"action":"listAccounts"}'); person jsonb;
begin
  perform pg_temp.check_ok(jsonb_array_length(roster)=4
    and (select count(distinct value->>'id') from jsonb_array_elements(roster))=4,'each registered account is listed once');
  select value into person from jsonb_array_elements(roster) where value->>'id'='10000000-0000-4000-8000-000000000002';
  perform pg_temp.check_ok(person->>'email'='eagle-2@example.invalid' and person->>'username'='second.member'
    and person->>'invitedEmail'='old-1@example.invalid' and person->>'createdAt' is not null,'contact details come from Auth and Team');
  select value into person from jsonb_array_elements(roster) where value->>'id'='10000000-0000-4000-8000-000000000005';
  perform pg_temp.check_ok(person->>'status'='pending' and person->>'role'='member'
    and person->'username'='null'::jsonb and person->'invitedEmail'='null'::jsonb,'request without a username or invitation');
end $$;
-- Rejection is terminal: neither approval nor a new registration restores it.
select iam.command('{"action":"revoke","targetId":"10000000-0000-4000-8000-000000000005","expectedRev":1,"commandId":"40000000-0000-4000-8000-000000000051"}');
select pg_temp.expect_error('select iam.command(''{"action":"approve","targetId":"10000000-0000-4000-8000-000000000005","expectedRev":2,"commandId":"40000000-0000-4000-8000-000000000052"}'')','42501');
select pg_temp.expect_error('select iam.command(''{"action":"setRole","role":"admin","targetId":"10000000-0000-4000-8000-000000000006","expectedRev":1,"commandId":"40000000-0000-4000-8000-000000000053"}'')','22023');
select pg_temp.login('5');
select pg_temp.check_ok(not iam.can_access() and iam.access_state()#>>'{account,status}'='revoked','rejected');
select pg_temp.expect_error('select iam.command(''{"action":"register","commandId":"40000000-0000-4000-8000-000000000054"}'')','PT409');
-- Administrators approve members, but never touch other administrators or roles.
select pg_temp.login('1');
select iam.command('{"action":"approve","targetId":"10000000-0000-4000-8000-000000000006","expectedRev":1,"commandId":"40000000-0000-4000-8000-000000000055"}');
select iam.command('{"action":"setRole","role":"admin","targetId":"10000000-0000-4000-8000-000000000006","expectedRev":2,"commandId":"40000000-0000-4000-8000-000000000056"}');
select iam.command('{"action":"setRole","role":"admin","targetId":"10000000-0000-4000-8000-000000000002","expectedRev":4,"commandId":"40000000-0000-4000-8000-000000000057"}');
select pg_temp.login('6');
do $$
declare verb text;
begin
  foreach verb in array array['suspend','revoke','approve','setRole'] loop
    perform pg_temp.expect_error(format('select iam.command(%L)',jsonb_build_object('action',verb,'role','member',
      'targetId','10000000-0000-4000-8000-000000000002','expectedRev',5,'commandId',gen_random_uuid())),'42501');
    perform pg_temp.expect_error(format('select iam.command(%L)',jsonb_build_object('action',verb,'role','owner',
      'targetId','10000000-0000-4000-8000-000000000006','expectedRev',3,'commandId',gen_random_uuid())),'42501');
  end loop;
end $$;
-- The list is empty outside a verified administrative command.
reset role;
select set_config('eagle.manage','off',true);
select pg_temp.check_ok(not exists(select from iam.directory()),'directory requires the management scope');
rollback to savepoint open_registration;
update ops.changes set created_at=now()-interval '31 days' where cursor<3;
select ops.prune_sync('10000000-0000-4000-8000-000000000002');
set local role eagle_api;
select pg_temp.login('2');
select pg_temp.check_ok(iam.command(jsonb_build_object('action','changes','generation',iam.access_state()#>>'{sync,generation}','cursor',1))->>'reset'='true','expired cursor');
select pg_temp.login('1');
select iam.command('{"action":"suspend","targetId":"10000000-0000-4000-8000-000000000002","commandId":"40000000-0000-4000-8000-000000000006","expectedRev":4}');
select pg_temp.login('2');
select pg_temp.check_ok(not iam.can_access() and iam.access_state()#>>'{account,status}'='suspended','suspended immediately');
select pg_temp.expect_error('select iam.monitor_read()','42501');
select pg_temp.expect_error($q$select iam.monitor_record('[{"source":"stocks","panel":"chart","origin":"panel","state":"ok"}]')$q$,'42501');
select pg_temp.expect_error('select iam.command(''{"action":"changes"}'')','42501');
select pg_temp.expect_error('select iam.command(''{"action":"updateProfile","commandId":"40000000-0000-4000-8000-000000000041"}'')','42501');
select pg_temp.login('1');
select iam.command('{"action":"approve","commandId":"40000000-0000-4000-8000-000000000030","targetId":"10000000-0000-4000-8000-000000000002","expectedRev":5}');
select pg_temp.login('2');
select pg_temp.expect_error('select iam.access_state()','PT401');
select pg_temp.expect_error('select iam.command(''{"action":"changes"}'')','PT401');
select pg_temp.expect_error('select iam.command(''{"action":"updateProfile","commandId":"40000000-0000-4000-8000-000000000042"}'')','PT401');
reset role;
insert into auth.sessions(id,user_id,created_at) values ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',clock_timestamp());
set local role eagle_api;
select set_config('eagle.session_id','30000000-0000-4000-8000-000000000002',true);
select pg_temp.check_ok(iam.can_access(),'reactivation requires fresh login');
select pg_temp.check_ok(iam.command('{"action":"changes"}')#>>'{state,account,status}'='active','new session can run commands');
select set_config('eagle.session_id','20000000-0000-4000-8000-000000000001',true);
select pg_temp.expect_error('select iam.access_state()','PT401');
reset role;
delete from auth.sessions where user_id='10000000-0000-4000-8000-000000000001';
set local role eagle_api;
select pg_temp.login('1');
select pg_temp.check_ok(not iam.can_access(),'revoked session');
reset role;
set local role authenticated;
select pg_temp.expect_error('select iam.monitor_read()','42501');
select pg_temp.expect_error('select iam.access_state()','42501');
select pg_temp.expect_error('select * from iam.profiles','42501');
reset role;
set local role anon;
select pg_temp.expect_error('select * from ops.audit_events','42501');
reset role;
select pg_temp.check_ok((select count(*)=9 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname in ('iam','ops') and c.relkind='r'),'RLS on every table');
rollback;
