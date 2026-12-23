-- Run as migration owner in a test database. All fixtures roll back.
begin isolation level read committed;
set local plpgsql.check_asserts = on;

create function pg_temp.login(who text) returns void language plpgsql as $$
begin
  perform set_config('eagle.actor_id',current_setting('fixture.'||who),true);
  perform set_config('eagle.session_id',current_setting('fixture.'||who||'_session'),true);
end $$;
create function pg_temp.reject_workspace(body jsonb, wanted text) returns void language plpgsql as $$
begin
  begin
    perform persistence.workspace(body);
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
    assert not has_any_column_privilege(data_role,'persistence.workspace_resources','select,insert,update,references');
    assert not has_table_privilege(data_role,'persistence.workspace_resources','delete,truncate,trigger');
    assert not has_schema_privilege(data_role,'persistence','create');
    assert has_schema_privilege(data_role,'persistence','usage')=(data_role='eagle_api');
    assert has_function_privilege(data_role,'persistence.workspace(jsonb)','execute')=(data_role='eagle_api');
  end loop;
  assert (select relrowsecurity and relowner<>'eagle_engine'::regrole
    from pg_class where oid='persistence.workspace_resources'::regclass);
  assert (select prosecdef and proowner='eagle_engine'::regrole and proconfig @> array['search_path=""']
    from pg_proc where oid='persistence.workspace(jsonb)'::regprocedure);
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
  pull jsonb := jsonb_build_object('action','workspacePull','accountId',alice);
  page jsonb;
  initial jsonb;
  edit jsonb;
  change_set jsonb := '{"layout:Main":{"title":"private"},"panel.A_1-B":{"x":2}}';
begin
  perform set_config('eagle.session_id','',true);
  perform pg_temp.reject_workspace(pull,'PT401');
  perform pg_temp.login('alice');
  perform pg_temp.reject_workspace(pull-'accountId','42501');
  perform pg_temp.reject_workspace(pull||jsonb_build_object('accountId',bob),'42501');
  perform pg_temp.reject_workspace(pull||'{"action":"syncPull"}','22023');
  perform pg_temp.reject_workspace(pull||'{"afterRev":-1}','22023');
  perform pg_temp.reject_workspace(pull||'{"afterRev":"0"}','22023');
  perform pg_temp.reject_workspace(pull||'{"generation":null}','22023');
  perform pg_temp.reject_workspace(pull||'{"cursor":0}','22023');

  page := persistence.workspace(pull);
  assert page-'generation'='{"reset":true,"rev":0,"changes":{}}' and page?'generation';
  pull := pull||jsonb_build_object('generation',page->'generation','afterRev',0);
  initial := jsonb_build_object('action','workspaceWrite','accountId',alice,'commandId',gen_random_uuid(),
    'generation',page->'generation','expectedRev',0,'changes',change_set);
  perform set_config('fixture.initial',initial::text,true);
  perform pg_temp.reject_workspace(initial||jsonb_build_object('accountId',bob),'42501');
  perform pg_temp.reject_workspace(initial||jsonb_build_object('generation',gen_random_uuid()),'PT409');
  perform pg_temp.reject_workspace(initial-'generation','22023');
  perform pg_temp.reject_workspace(initial-'expectedRev','22023');
  perform pg_temp.reject_workspace(initial||'{"expectedRev":"0"}','22023');
  perform pg_temp.reject_workspace(initial||'{"commandId":"x"}','22023');
  perform pg_temp.reject_workspace(initial||'{"extra":true}','22023');
  perform pg_temp.reject_workspace(initial-'changes','22023');
  perform pg_temp.reject_workspace(initial||'{"changes":{}}','22023');
  perform pg_temp.reject_workspace(initial||'{"changes":["x"]}','22023');
  perform pg_temp.reject_workspace(initial||'{"changes":{"a":{},"b":[]}}','22023');
  perform pg_temp.reject_workspace(initial||'{"changes":{"a":{},"../bad":null}}','22023');
  perform pg_temp.reject_workspace(initial||jsonb_build_object('changes',jsonb_build_object(repeat('x',201),null)),'22023');
  assert persistence.workspace(pull)-'generation'='{"reset":false,"rev":0,"changes":{}}';

  assert persistence.workspace(initial)='{"rev":1}';
  assert persistence.workspace(initial)='{"rev":1}', 'retry';
  perform pg_temp.reject_workspace(initial||'{"changes":{"a":null}}','PT409');
  perform pg_temp.reject_workspace(initial||jsonb_build_object('commandId',gen_random_uuid()),'PT409');
  assert persistence.workspace(pull)->'changes'=change_set;
  assert persistence.workspace(pull||'{"afterRev":1}')-'generation'='{"reset":false,"rev":1,"changes":{}}';

  perform pg_temp.login('bob');
  perform set_config('eagle.manage','on',true),set_config('eagle.target',alice,true);
  perform pg_temp.reject_workspace(pull,'42501');
  perform pg_temp.reject_workspace(initial,'42501');
  page := persistence.workspace(pull||jsonb_build_object('accountId',bob));
  assert page->'changes'='{}', 'administrator cannot read member resources';
  assert persistence.workspace(initial||jsonb_build_object('accountId',bob,'generation',page->'generation',
    'changes','{"layout:Main":{"title":"other"}}'::jsonb))='{"rev":1}', 'command id scoped by account';
  perform pg_temp.login('alice');

  edit := initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',1,
    'changes','{"layout:Main":null,"panel.new":{"x":4}}'::jsonb);
  assert persistence.workspace(edit)='{"rev":2}';
  assert persistence.workspace(initial)='{"rev":1}', 'old receipt never resurrects a resource';
  page := persistence.workspace(pull||'{"afterRev":1}');
  assert page->'changes'=edit->'changes' and page @> '{"rev":2,"reset":false}';
  page := persistence.workspace(pull||'{"afterRev":9}');
  assert page->'changes'=(change_set||(edit->'changes')) and page @> '{"rev":2,"reset":true}';
  assert persistence.workspace(pull-'generation')=page;
  assert persistence.workspace(pull-'afterRev')=page;
  assert persistence.workspace(pull||jsonb_build_object('generation',gen_random_uuid()))=page;
  assert persistence.sync(jsonb_build_object('action','syncPull','accountId',alice))->'documents'='[]';
end $$;
reset role;

do $$
declare person uuid := current_setting('fixture.alice')::uuid;
begin
  assert (select count(*)=2 and bool_and(result=jsonb_build_object('rev',result->'rev'))
    from ops.receipts where owner_id=person);
  assert (select count(*)=2 and bool_and(changes#>>'{0,type}'='workspace' and changes::text not like '%private%')
    from ops.changes where owner_id=person);
  assert (select count(*)=2 from persistence.workspace_resources where owner_id=person and rev=2);
  perform ops.record_change(person,'account',person,2);
  update ops.changes set created_at=now()-interval '31 days' where owner_id=person;
  perform ops.prune_sync(person);
end $$;
set local role eagle_api;
do $$
declare
  pull jsonb := (current_setting('fixture.initial')::jsonb-array['changes','commandId','expectedRev'])
    || '{"action":"workspacePull","afterRev":1}';
begin
  assert persistence.workspace(pull)-'generation'=
    '{"reset":false,"rev":2,"changes":{"layout:Main":null,"panel.new":{"x":4}}}', 'independent of IAM events';
end $$;
reset role;

savepoint limits;
insert into ops.receipts(owner_id,generation,command_id,fingerprint,result,created_at)
  select owner_id,generation,gen_random_uuid(),'document:rate-test','{}',clock_timestamp()
  from ops.sync_heads cross join generate_series(1,118) where owner_id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
do $$
declare initial jsonb := current_setting('fixture.initial')::jsonb;
begin
  assert persistence.workspace(initial)='{"rev":1}', 'retry is free';
  perform pg_temp.reject_workspace(initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2),'PT429');
end $$;
rollback to savepoint limits;

savepoint capacity;
set local role eagle_api;
do $$
declare
  edit jsonb := current_setting('fixture.initial')::jsonb||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2);
  changes jsonb;
begin
  perform pg_temp.reject_workspace(edit||jsonb_build_object('changes',jsonb_build_object('large',
    jsonb_build_object('text',repeat('0',3670016)))),'PT413');
  perform pg_temp.reject_workspace(edit||jsonb_build_object('changes',jsonb_build_object('large',
    jsonb_build_object('text',repeat('0',3145728)))),'PT413');
  select jsonb_object_agg('deleted.'||i,null::jsonb) into changes from generate_series(1,4093) i;
  assert persistence.workspace(edit||jsonb_build_object('changes',changes))='{"rev":3}';
  edit := edit||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',3);
  perform pg_temp.reject_workspace(edit||'{"changes":{"panel.new":null,"extra":{}}}','PT413');
  assert persistence.workspace(jsonb_build_object('action','workspacePull','accountId',edit->'accountId'))
    #>'{changes,panel.new}'='{"x":4}', 'whole batch rolled back';
  assert persistence.workspace(edit||'{"changes":{"panel.new":null}}')='{"rev":4}', 'delete at capacity';
end $$;
rollback to savepoint capacity;

update iam.accounts set status='suspended' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_workspace(current_setting('fixture.initial')::jsonb,'42501');
select pg_temp.reject_workspace(jsonb_build_object('action','workspacePull','accountId',current_setting('fixture.alice')),'42501');
reset role;
update iam.accounts set status='active' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_workspace(current_setting('fixture.initial')::jsonb,'PT401');
rollback;
