-- Run as migration owner in a test database. All fixtures roll back.
begin isolation level read committed;
set local plpgsql.check_asserts = on;

create function pg_temp.login(who text) returns void language plpgsql as $$
begin
  perform set_config('eagle.actor_id',current_setting('fixture.'||who),true);
  perform set_config('eagle.session_id',current_setting('fixture.'||who||'_session'),true);
end $$;
create function pg_temp.reject_sync(body jsonb, wanted text) returns void language plpgsql as $$
begin
  begin
    perform persistence.sync(body);
  exception when others then
    if sqlstate=wanted then return; end if;
    raise;
  end;
  raise exception 'Expected SQLSTATE %',wanted;
end $$;

do $$
declare
  who text;
  person uuid;
  sid uuid;
  address text;
  data_role name;
begin
  foreach data_role in array array['anon','authenticated','service_role','eagle_api'] loop
    assert not has_any_column_privilege(data_role,'persistence.documents','select,insert,update,references');
    assert not has_table_privilege(data_role,'persistence.documents','delete,truncate,trigger');
    assert not has_schema_privilege(data_role,'persistence','create');
    assert has_schema_privilege(data_role,'persistence','usage')=(data_role='eagle_api');
    assert has_function_privilege(data_role,'persistence.sync(jsonb)','execute')=(data_role='eagle_api');
  end loop;
  assert (select relrowsecurity and relowner<>'eagle_engine'::regrole
    from pg_class where oid='persistence.documents'::regclass);
  assert (select prosecdef and proowner='eagle_engine'::regrole and proconfig @> array['search_path=""']
    from pg_proc where oid='persistence.sync(jsonb)'::regprocedure);
  foreach who in array array['alice','bob'] loop
    person := gen_random_uuid();
    sid := gen_random_uuid();
    address := person::text||'@example.invalid';
    perform set_config('fixture.'||who,person::text,true),set_config('fixture.'||who||'_session',sid::text,true);
    insert into iam.invites(email_norm,expires_at,invited_by)
      values(address,clock_timestamp()+interval '1 hour',(select id from iam.accounts limit 1));
    insert into auth.users(id,email,email_confirmed_at,invited_at,is_anonymous)
      values(person,address,now(),clock_timestamp(),false);
    insert into auth.sessions(id,user_id,created_at) values(sid,person,clock_timestamp());
    insert into iam.accounts(id,status,role,approved_at)
      values(person,'active',case when who='bob' then 'admin' else 'member' end,now());
    insert into ops.sync_heads(owner_id) values(person);
    update iam.invites set accepted_by=person,state='accepted',accepted_at=clock_timestamp()
      where email_norm=address;
  end loop;
end $$;
set constraints auth.eagle_auth_invite_only immediate;

set local role eagle_api;
do $$
declare
  alice text := current_setting('fixture.alice');
  bob text := current_setting('fixture.bob');
  pull jsonb := jsonb_build_object('action','syncPull','accountId',alice);
  page jsonb;
  next_page jsonb;
  write_doc jsonb;
  removal jsonb;
begin
  perform set_config('eagle.session_id','',true);
  perform pg_temp.reject_sync(pull,'PT401');
  perform pg_temp.login('alice');
  perform pg_temp.reject_sync(pull-'accountId','42501');
  perform pg_temp.reject_sync(pull||jsonb_build_object('accountId',bob),'42501');
  page := persistence.sync(pull);
  assert page @> '{"reset":true,"cursor":0,"more":false,"documents":[]}' and page?'generation';
  pull := pull||jsonb_build_object('generation',page->'generation','cursor',0);
  write_doc := jsonb_build_object('action','syncWrite','key','layout:main','accountId',alice,
    'commandId',gen_random_uuid(),'generation',page->'generation','expectedRev',0,'value','{"title":"private"}'::jsonb);
  perform set_config('fixture.write_doc',write_doc::text,true);
  perform pg_temp.reject_sync(write_doc||jsonb_build_object('accountId',bob),'42501');
  perform pg_temp.reject_sync(write_doc||jsonb_build_object('generation',gen_random_uuid()),'PT409');
  perform pg_temp.reject_sync(write_doc||'{"key":"../bad"}','22023');
  perform pg_temp.reject_sync(write_doc||'{"value":[]}','22023');
  perform pg_temp.reject_sync(write_doc-'value','22023');
  perform pg_temp.reject_sync(write_doc||'{"expectedRev":"0"}','22023');
  perform pg_temp.reject_sync(write_doc||jsonb_build_object('value',jsonb_build_object('s',repeat('x',65536))),'PT413');

  assert persistence.sync(write_doc)='{"rev":1}';
  assert persistence.sync(write_doc)='{"rev":1}', 'retry';
  perform pg_temp.reject_sync(write_doc||'{"value":null}','PT409');
  perform pg_temp.reject_sync(write_doc||jsonb_build_object('commandId',gen_random_uuid()),'PT409');
  page := persistence.sync(pull);
  assert page->'documents'='[{"key":"layout:main","rev":1,"value":{"title":"private"}}]';
  assert page @> '{"reset":false,"cursor":1,"more":false}';
  assert persistence.sync(pull||'{"cursor":9}')->>'reset'='true';
  assert persistence.sync(pull||jsonb_build_object('generation',gen_random_uuid()))->>'reset'='true';

  perform pg_temp.login('bob');
  perform set_config('eagle.manage','on',true),set_config('eagle.target',alice,true);
  perform pg_temp.reject_sync(pull,'42501');
  perform pg_temp.reject_sync(write_doc,'42501');
  page := persistence.sync(pull||jsonb_build_object('accountId',bob));
  assert page->'documents'='[]', 'administrator cannot read member documents';
  assert persistence.sync(write_doc||jsonb_build_object('accountId',bob,'generation',page->'generation',
    'value','{"title":"other"}'::jsonb))='{"rev":1}', 'key and command id scoped by account';
  perform pg_temp.login('alice');

  removal := write_doc||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',1,'value',null);
  assert persistence.sync(removal)='{"rev":2}';
  assert persistence.sync(write_doc)='{"rev":1}', 'old receipt never resurrects a key';
  assert persistence.sync(pull||'{"cursor":1}')->'documents'='[{"key":"layout:main","rev":2,"value":null}]';
  for i in 1..8 loop
    perform persistence.sync(write_doc||jsonb_build_object('commandId',gen_random_uuid(),'key','key.'||i));
  end loop;
  page := persistence.sync(pull-'generation');
  assert page @> '{"reset":true,"more":true,"cursor":9}' and jsonb_array_length(page->'documents')=8;
  assert page#>>'{documents,7,key}'='key.7';
  assert persistence.sync(write_doc||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2))='{"rev":3}';
  next_page := persistence.sync(pull||jsonb_build_object('cursor',page->'cursor'));
  assert next_page @> '{"reset":false,"more":false,"cursor":11}';
  assert next_page#>>'{documents,0,key}'='key.8' and next_page#>>'{documents,1,rev}'='3';
end $$;
reset role;

do $$
declare person uuid := current_setting('fixture.alice')::uuid;
begin
  assert (select count(*)=11 and bool_and(result=jsonb_build_object('rev',result->'rev'))
    from ops.receipts where owner_id=person);
  assert (select count(*)=11 and bool_and(changes#>>'{0,type}'='document' and changes::text not like '%private%')
    from ops.changes where owner_id=person);
  perform ops.record_change(person,'account',person,2);
  update ops.changes set created_at=now()-interval '31 days' where owner_id=person;
  perform ops.prune_sync(person);
end $$;
set local role eagle_api;
do $$
declare
  pull jsonb := (current_setting('fixture.write_doc')::jsonb - array['key','commandId','expectedRev','value'])
    || '{"action":"syncPull","cursor":10}';
begin
  assert persistence.sync(pull) @> '{"cursor":12,"more":false,"reset":false,"documents":[{"rev":3}]}';
  assert persistence.sync(pull||'{"cursor":11}')->'documents'='[]', 'skip trailing IAM event';
end $$;
reset role;

savepoint limits;
insert into ops.receipts(owner_id,generation,command_id,fingerprint,result,created_at)
  select owner_id,generation,gen_random_uuid(),'document:rate-test','{}',clock_timestamp()
  from ops.sync_heads cross join generate_series(1,120) where owner_id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
do $$
declare original jsonb := current_setting('fixture.write_doc')::jsonb;
begin
  assert persistence.sync(original)='{"rev":1}', 'retry is free';
  perform pg_temp.reject_sync(original||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',3),'PT429');
end $$;
rollback to savepoint limits;

savepoint full_account;
insert into persistence.documents(owner_id,key,rev,cursor,value)
  select current_setting('fixture.alice')::uuid,'deleted.'||n,1,12+n,'null' from generate_series(1,1015) n;
set local role eagle_api;
select pg_temp.reject_sync(current_setting('fixture.write_doc')::jsonb||
  jsonb_build_object('commandId',gen_random_uuid(),'key','overflow'),'PT413');
rollback to savepoint full_account;

update iam.accounts set status='suspended' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_sync(current_setting('fixture.write_doc')::jsonb,'42501');
select pg_temp.reject_sync(jsonb_build_object('action','syncPull','accountId',current_setting('fixture.alice')),'42501');
reset role;
update iam.accounts set status='active' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_sync(current_setting('fixture.write_doc')::jsonb,'PT401');
rollback;
