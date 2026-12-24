-- Run as migration owner in a test database. All fixtures roll back.
begin isolation level read committed;
set local plpgsql.check_asserts = on;

create function pg_temp.login(who text) returns void language plpgsql as $$
begin
  perform set_config('eagle.actor_id',current_setting('fixture.'||who),true);
  perform set_config('eagle.session_id',current_setting('fixture.'||who||'_session'),true);
end $$;
create function pg_temp.reject_journal(body jsonb, wanted text) returns void language plpgsql as $$
begin
  begin
    perform persistence.journal(body);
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
    assert not has_any_column_privilege(data_role,'persistence.journal_resources','select,insert,update,references');
    assert not has_table_privilege(data_role,'persistence.journal_resources','delete,truncate,trigger');
    assert not has_schema_privilege(data_role,'persistence','create');
    assert has_schema_privilege(data_role,'persistence','usage')=(data_role='eagle_api');
    assert has_function_privilege(data_role,'persistence.journal(jsonb)','execute')=(data_role='eagle_api');
  end loop;
  assert (select relrowsecurity and relowner<>'eagle_engine'::regrole
    from pg_class where oid='persistence.journal_resources'::regclass);
  assert (select prosecdef and proowner='eagle_engine'::regrole and proconfig @> array['search_path=""']
    from pg_proc where oid='persistence.journal(jsonb)'::regprocedure);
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
  pull jsonb := jsonb_build_object('action','journalPull','accountId',alice);
  page jsonb;
  initial jsonb;
  edit jsonb;
  change_set jsonb := '{"journal.trade:Main":{"title":"private"},"notes.A_1-B":{"x":2}}';
begin
  perform set_config('eagle.session_id','',true);
  perform pg_temp.reject_journal(pull,'PT401');
  perform pg_temp.login('alice');
  perform pg_temp.reject_journal(pull-'accountId','42501');
  perform pg_temp.reject_journal(pull||jsonb_build_object('accountId',bob),'42501');
  perform pg_temp.reject_journal(pull||'{"action":"syncPull"}','22023');
  perform pg_temp.reject_journal(pull||'{"action":"workspacePull"}','22023');
  perform pg_temp.reject_journal(pull||'{"afterRev":-1}','22023');
  perform pg_temp.reject_journal(pull||'{"afterRev":"0"}','22023');
  perform pg_temp.reject_journal(pull||'{"generation":null}','22023');
  perform pg_temp.reject_journal(pull||'{"cursor":0}','22023');

  page := persistence.journal(pull);
  assert page-'generation'='{"reset":true,"rev":0,"changes":{}}' and page?'generation';
  pull := pull||jsonb_build_object('generation',page->'generation','afterRev',0);
  initial := jsonb_build_object('action','journalWrite','accountId',alice,'commandId',gen_random_uuid(),
    'generation',page->'generation','expectedRev',0,'changes',change_set);
  perform set_config('fixture.initial',initial::text,true);
  perform pg_temp.reject_journal(initial||jsonb_build_object('accountId',bob),'42501');
  perform pg_temp.reject_journal(initial||jsonb_build_object('generation',gen_random_uuid()),'PT409');
  perform pg_temp.reject_journal(initial-'generation','22023');
  perform pg_temp.reject_journal(initial-'expectedRev','22023');
  perform pg_temp.reject_journal(initial||'{"expectedRev":"0"}','22023');
  perform pg_temp.reject_journal(initial||'{"commandId":"x"}','22023');
  perform pg_temp.reject_journal(initial||'{"extra":true}','22023');
  perform pg_temp.reject_journal(initial-'changes','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{}}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":["x"]}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{"journal.a":{},"notes.b":[]}}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{"journal.trade":{},"dashboard.a":{}}}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{"notes.":null}}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{"journal":null}}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{"journalXtrade":null}}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{"Notes.test":null}}','22023');
  perform pg_temp.reject_journal(initial||'{"action":"workspaceWrite"}','22023');
  perform pg_temp.reject_journal(initial||'{"changes":{"journal.a":{},"notes../bad":null}}','22023');
  perform pg_temp.reject_journal(initial||jsonb_build_object('changes',jsonb_build_object('journal.'||repeat('x',193),null)),'22023');
  assert persistence.journal(pull)-'generation'='{"reset":false,"rev":0,"changes":{}}';

  assert persistence.journal(initial)='{"rev":1}';
  assert persistence.journal(initial)='{"rev":1}', 'retry';
  perform pg_temp.reject_journal(initial||'{"changes":{"journal.a":null}}','PT409');
  perform pg_temp.reject_journal(initial||jsonb_build_object('commandId',gen_random_uuid()),'PT409');
  assert persistence.journal(pull)->'changes'=change_set;
  assert persistence.journal(pull||'{"afterRev":1}')-'generation'='{"reset":false,"rev":1,"changes":{}}';

  perform pg_temp.login('bob');
  perform set_config('eagle.manage','on',true),set_config('eagle.target',alice,true);
  perform pg_temp.reject_journal(pull,'42501');
  perform pg_temp.reject_journal(initial,'42501');
  page := persistence.journal(pull||jsonb_build_object('accountId',bob));
  assert page->'changes'='{}', 'administrator cannot read member resources';
  assert persistence.journal(initial||jsonb_build_object('accountId',bob,'generation',page->'generation',
    'changes','{"journal.trade:Main":{"title":"other"}}'::jsonb))='{"rev":1}', 'command id scoped by account';
  perform pg_temp.login('alice');

  edit := initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',1,
    'changes','{"journal.trade:Main":null,"notes.new":{"x":4}}'::jsonb);
  assert persistence.journal(edit)='{"rev":2}';
  assert persistence.journal(initial)='{"rev":1}', 'old receipt never resurrects a resource';
  page := persistence.journal(pull||'{"afterRev":1}');
  assert page->'changes'=edit->'changes' and page @> '{"rev":2,"reset":false}';
  page := persistence.journal(pull||'{"afterRev":9}');
  assert page->'changes'=(change_set||(edit->'changes')) and page @> '{"rev":2,"reset":true}';
  assert persistence.journal(pull-'generation')=page;
  assert persistence.journal(pull-'afterRev')=page;
  assert persistence.journal(pull||jsonb_build_object('generation',gen_random_uuid()))=page;
  assert persistence.sync(jsonb_build_object('action','syncPull','accountId',alice))->'documents'='[]';
end $$;
reset role;

do $$
declare person uuid := current_setting('fixture.alice')::uuid;
begin
  assert (select count(*)=2 and bool_and(result=jsonb_build_object('rev',result->'rev'))
    from ops.receipts where owner_id=person);
  assert (select count(*)=2 and bool_and(changes#>>'{0,type}'='journal' and changes::text not like '%private%')
    from ops.changes where owner_id=person);
  assert (select count(*)=2 from persistence.journal_resources where owner_id=person and rev=2);
  perform ops.record_change(person,'account',person,2);
  update ops.changes set created_at=now()-interval '31 days' where owner_id=person;
  perform ops.prune_sync(person);
end $$;
set local role eagle_api;
do $$
declare
  pull jsonb := (current_setting('fixture.initial')::jsonb-array['changes','commandId','expectedRev'])
    || '{"action":"journalPull","afterRev":1}';
begin
  assert persistence.journal(pull)-'generation'=
    '{"reset":false,"rev":2,"changes":{"journal.trade:Main":null,"notes.new":{"x":4}}}', 'independent of IAM events';
end $$;
reset role;

-- A workspace upload cannot change the Journal revision, leak into Journal
-- pulls or claim a Journal receipt. Both channels still share the rate limit.
savepoint channels;
set local role eagle_api;
do $$
declare
  initial jsonb := current_setting('fixture.initial')::jsonb;
  pull jsonb := jsonb_build_object('action','workspacePull','accountId',initial->'accountId');
  layout jsonb := initial||'{"action":"workspaceWrite","changes":{"navigation":{"version":1}}}';
  page jsonb;
begin
  page := persistence.workspace(pull);
  assert page-'generation'='{"reset":true,"rev":0,"changes":{}}';
  begin
    perform persistence.workspace(layout);
    raise exception 'Reused journal command accepted by workspace';
  exception when sqlstate 'PT409' then null;
  end;
  layout := layout||jsonb_build_object('commandId',gen_random_uuid());
  assert persistence.workspace(layout)='{"rev":1}';
  perform pg_temp.reject_journal(initial||jsonb_build_object('commandId',layout->'commandId','expectedRev',2),'PT409');
  page := persistence.journal(pull||'{"action":"journalPull"}');
  assert page->>'rev'='2' and not (page->'changes'?'navigation');
  assert persistence.journal(initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2,
    'changes',jsonb_build_object('journal.'||repeat('x',192),'{}'::jsonb)))='{"rev":3}';
  assert persistence.workspace(pull)-'generation'='{"reset":true,"rev":1,"changes":{"navigation":{"version":1}}}';
end $$;
reset role;
rollback to savepoint channels;

savepoint limits;
insert into ops.receipts(owner_id,generation,command_id,fingerprint,result,created_at)
  select owner_id,generation,gen_random_uuid(),'document:workspace:rate-test','{}',clock_timestamp()
  from ops.sync_heads cross join generate_series(1,118) where owner_id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
do $$
declare initial jsonb := current_setting('fixture.initial')::jsonb;
begin
  assert persistence.journal(initial)='{"rev":1}', 'retry is free';
  perform pg_temp.reject_journal(initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2),'PT429');
end $$;
rollback to savepoint limits;

savepoint capacity;
set local role eagle_api;
do $$
declare
  edit jsonb := current_setting('fixture.initial')::jsonb||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2);
  changes jsonb;
begin
  perform pg_temp.reject_journal(edit||jsonb_build_object('changes',jsonb_build_object('notes.large',
    jsonb_build_object('text',repeat('0',3670016)))),'PT413');
  perform pg_temp.reject_journal(edit||jsonb_build_object('changes',jsonb_build_object('notes.large',
    jsonb_build_object('text',repeat('0',3145728)))),'PT413');
  select jsonb_object_agg('journal.deleted.'||i,null::jsonb) into changes from generate_series(1,4093) i;
  assert persistence.journal(edit||jsonb_build_object('changes',changes))='{"rev":3}';
  edit := edit||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',3);
  perform pg_temp.reject_journal(edit||'{"changes":{"notes.new":null,"journal.extra":{}}}','PT413');
  assert persistence.journal(jsonb_build_object('action','journalPull','accountId',edit->'accountId'))
    #>'{changes,notes.new}'='{"x":4}', 'whole batch rolled back';
  assert persistence.journal(edit||'{"changes":{"notes.new":null}}')='{"rev":4}', 'delete at capacity';
end $$;
rollback to savepoint capacity;

update iam.accounts set status='suspended' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_journal(current_setting('fixture.initial')::jsonb,'42501');
select pg_temp.reject_journal(jsonb_build_object('action','journalPull','accountId',current_setting('fixture.alice')),'42501');
reset role;
update iam.accounts set status='active' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_journal(current_setting('fixture.initial')::jsonb,'PT401');
rollback;
