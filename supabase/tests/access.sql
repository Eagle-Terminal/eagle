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
  update auth.users set invited_at=clock_timestamp() where id=uid;
  set constraints auth.eagle_auth_invite_only immediate;
  set constraints auth.eagle_auth_invite_only deferred;
  insert into auth.sessions(id,user_id,created_at) values(('20000000-0000-4000-8000-00000000000'||who)::uuid,uid,clock_timestamp());
end $$;
select pg_temp.expect_error('select pg_temp.register(''1'')','42501');
select iam.bootstrap_invite('Eagle-1@example.invalid');
set constraints auth.eagle_auth_invite_only immediate;
select pg_temp.expect_error('insert into auth.users(id,email) values(gen_random_uuid(),''eagle-1@example.invalid'')','42501');
set constraints auth.eagle_auth_invite_only deferred;
select pg_temp.register('1');
set local role eagle_api;
select pg_temp.check_ok(not iam.can_access(),'no session');
select pg_temp.expect_error('select iam.access_state()','PT401');
select pg_temp.login('1');
select pg_temp.check_ok(iam.access_state()#>>'{account,status}'='uninvited','uninvited user');
select pg_temp.expect_error('select * from iam.accounts','42501');
select pg_temp.expect_error('select * from iam.identity_at(clock_timestamp())','42501');
select pg_temp.expect_error('select iam.bootstrap_invite(''e@e.invalid'')','42501');
select iam.command('{"action":"acceptInvite","commandId":"40000000-0000-4000-8000-000000000001"}');
select pg_temp.check_ok(not iam.can_access() and iam.access_state()#>>'{account,role}'='member','metadata cannot set role');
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
select iam.command('{"action":"acceptInvite","commandId":"40000000-0000-4000-8000-000000000003"}');
select pg_temp.check_ok(not iam.can_access() and iam.access_state()->'profile'='null'::jsonb,'pending account');
select pg_temp.login('1');
select iam.command('{"action":"approve","commandId":"40000000-0000-4000-8000-000000000004","targetId":"10000000-0000-4000-8000-000000000002","expectedRev":1}');
select pg_temp.login('2');
select pg_temp.check_ok(iam.can_access(),'member active');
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
select pg_temp.expect_error('select pg_temp.register(''3'')','42501');
select pg_temp.check_ok((select count(*)=2 from ops.audit_events e join iam.invites i on i.id=e.invite_id
  where i.email_norm='eagle-3@example.invalid' and e.action in ('invite','cancelInvite')), 'invite and cancellation share an audit ID');
select pg_temp.check_ok((select count(*)=2 from ops.audit_events e join iam.invites i on i.id=e.invite_id
  where i.email_norm='eagle-2@example.invalid' and e.action in ('invite','acceptInvite')), 'acceptance keeps the original invite ID');
select pg_temp.check_ok((select count(*)=2 from ops.audit_events where action='setRole'
  and ((role_before='member' and role_after='admin') or (role_before='admin' and role_after='member'))),
  'audit includes both sides of each role change');

-- A verified user can outlive a reservation. Neither cancellation nor expiry
-- allows that user's old Auth invitation to claim a replacement reservation.
savepoint replaced_invites;
set local role eagle_api;
select iam.command(jsonb_build_object('action','invite','email','eagle-4@example.invalid','commandId',gen_random_uuid()));
select iam.command(jsonb_build_object('action','invite','email','eagle-5@example.invalid','commandId',gen_random_uuid()));
reset role;
select pg_temp.register('4'),pg_temp.register('5');
update iam.invites set expires_at=clock_timestamp() where email_norm='eagle-5@example.invalid';
select iam.command(jsonb_build_object('action','cancelInvite','commandId',gen_random_uuid(),'expectedRev',1,'targetId',id))
  from iam.invites where email_norm='eagle-4@example.invalid';
select pg_sleep(0.01);
set local role eagle_api;
select iam.command(jsonb_build_object('action','invite','email','eagle-4@example.invalid','commandId',gen_random_uuid()));
select iam.command(jsonb_build_object('action','invite','email','eagle-5@example.invalid','commandId',gen_random_uuid()));
select pg_temp.login('4');
select pg_temp.expect_error('select iam.command(''{"action":"acceptInvite","commandId":"40000000-0000-4000-8000-000000000044"}'')','42501');
select pg_temp.login('5');
select pg_temp.expect_error('select iam.command(''{"action":"acceptInvite","commandId":"40000000-0000-4000-8000-000000000045"}'')','42501');
reset role;
update auth.users set invited_at=clock_timestamp() where email='eagle-5@example.invalid';
set local role eagle_api;
select pg_temp.check_ok(iam.command(jsonb_build_object('action','acceptInvite','commandId',gen_random_uuid()))->>'status'='pending',
  'fresh Auth invitation still requires approval');
rollback to savepoint replaced_invites;
update ops.changes set created_at=now()-interval '31 days' where cursor<3;
select ops.prune_sync('10000000-0000-4000-8000-000000000002');
set local role eagle_api;
select pg_temp.login('2');
select pg_temp.check_ok(iam.command(jsonb_build_object('action','changes','generation',iam.access_state()#>>'{sync,generation}','cursor',1))->>'reset'='true','expired cursor');
select pg_temp.login('1');
select iam.command('{"action":"suspend","targetId":"10000000-0000-4000-8000-000000000002","commandId":"40000000-0000-4000-8000-000000000006","expectedRev":4}');
select pg_temp.login('2');
select pg_temp.check_ok(not iam.can_access() and iam.access_state()#>>'{account,status}'='suspended','suspended immediately');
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
select pg_temp.expect_error('select iam.access_state()','42501');
select pg_temp.expect_error('select * from iam.profiles','42501');
reset role;
set local role anon;
select pg_temp.expect_error('select * from ops.audit_events','42501');
reset role;
select pg_temp.check_ok((select count(*)=8 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname in ('iam','ops') and c.relkind='r'),'RLS on every table');
rollback;
