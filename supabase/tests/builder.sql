-- Run as migration owner in a test database. All fixtures roll back.
begin isolation level read committed;
set local plpgsql.check_asserts = on;

create function pg_temp.login(who text) returns void language plpgsql as $$
begin
  -- The private API has its own connection, independent of the last REST call.
  perform set_config('request.jwt.claims','{}',true);
  perform set_config('eagle.actor_id',current_setting('fixture.'||who),true);
  perform set_config('eagle.session_id',current_setting('fixture.'||who||'_session'),true);
end $$;
create function pg_temp.reject_builder(body jsonb, wanted text) returns void language plpgsql as $$
begin
  begin
    perform persistence.builder(body);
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
    assert not has_any_column_privilege(data_role,'persistence.builder_resources','select,insert,update,references');
    assert not has_table_privilege(data_role,'persistence.builder_resources','delete,truncate,trigger');
    assert not has_schema_privilege(data_role,'persistence','create');
    assert has_schema_privilege(data_role,'persistence','usage')=(data_role='eagle_api');
    assert has_function_privilege(data_role,'persistence.builder(jsonb)','execute')=(data_role='eagle_api');
  end loop;
  assert (select relrowsecurity and relowner<>'eagle_engine'::regrole
    from pg_class where oid='persistence.builder_resources'::regclass);
  assert (select prosecdef and proowner='eagle_engine'::regrole and proconfig @> array['search_path=""']
    from pg_proc where oid='persistence.builder(jsonb)'::regprocedure);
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
  pull jsonb := jsonb_build_object('action','builderPull','accountId',alice);
  page jsonb;
  initial jsonb;
  edit jsonb;
  change_set jsonb := '{"builder.script:Main":{"title":"private"},"builder.A_1-B":{"x":2}}';
begin
  perform set_config('eagle.session_id','',true);
  perform pg_temp.reject_builder(pull,'PT401');
  perform pg_temp.login('alice');
  perform pg_temp.reject_builder(pull-'accountId','42501');
  perform pg_temp.reject_builder(pull||jsonb_build_object('accountId',bob),'42501');
  perform pg_temp.reject_builder(pull||'{"action":"syncPull"}','22023');
  perform pg_temp.reject_builder(pull||'{"action":"workspacePull"}','22023');
  perform pg_temp.reject_builder(pull||'{"afterRev":-1}','22023');
  perform pg_temp.reject_builder(pull||'{"afterRev":"0"}','22023');
  perform pg_temp.reject_builder(pull||'{"generation":null}','22023');
  perform pg_temp.reject_builder(pull||'{"cursor":0}','22023');

  page := persistence.builder(pull);
  assert page-'generation'='{"reset":true,"rev":0,"changes":{}}' and page?'generation';
  pull := pull||jsonb_build_object('generation',page->'generation','afterRev',0);
  initial := jsonb_build_object('action','builderWrite','accountId',alice,'commandId',gen_random_uuid(),
    'generation',page->'generation','expectedRev',0,'changes',change_set);
  perform set_config('fixture.initial',initial::text,true);
  perform pg_temp.reject_builder(initial||jsonb_build_object('accountId',bob),'42501');
  perform pg_temp.reject_builder(initial||jsonb_build_object('generation',gen_random_uuid()),'PT409');
  perform pg_temp.reject_builder(initial-'generation','22023');
  perform pg_temp.reject_builder(initial-'expectedRev','22023');
  perform pg_temp.reject_builder(initial||'{"expectedRev":"0"}','22023');
  perform pg_temp.reject_builder(initial||'{"commandId":"x"}','22023');
  perform pg_temp.reject_builder(initial||'{"extra":true}','22023');
  perform pg_temp.reject_builder(initial-'changes','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":["x"]}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"builder.a":{},"builder.b":[]}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"builder.script":{},"dashboard.a":{}}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"builder.":null}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"notes.test":{}}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"journal.trade":null}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"builder":null}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"builderXtrade":null}}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"Builder.test":null}}','22023');
  perform pg_temp.reject_builder(initial||'{"action":"workspaceWrite"}','22023');
  perform pg_temp.reject_builder(initial||'{"changes":{"builder.a":{},"builder../bad":null}}','22023');
  perform pg_temp.reject_builder(initial||jsonb_build_object('changes',jsonb_build_object('builder.'||repeat('x',193),null)),'22023');
  assert persistence.builder(pull)-'generation'='{"reset":false,"rev":0,"changes":{}}';

  assert persistence.builder(initial)='{"rev":1}';
  assert persistence.builder(initial)='{"rev":1}', 'retry';
  perform pg_temp.reject_builder(initial||'{"changes":{"builder.a":null}}','PT409');
  perform pg_temp.reject_builder(initial||jsonb_build_object('commandId',gen_random_uuid()),'PT409');
  assert persistence.builder(pull)->'changes'=change_set;
  assert persistence.builder(pull||'{"afterRev":1}')-'generation'='{"reset":false,"rev":1,"changes":{}}';

  perform pg_temp.login('bob');
  perform set_config('eagle.manage','on',true),set_config('eagle.target',alice,true);
  perform pg_temp.reject_builder(pull,'42501');
  perform pg_temp.reject_builder(initial,'42501');
  page := persistence.builder(pull||jsonb_build_object('accountId',bob));
  assert page->'changes'='{}', 'administrator cannot read member resources';
  assert persistence.builder(initial||jsonb_build_object('accountId',bob,'generation',page->'generation',
    'changes','{"builder.script:Main":{"title":"other"}}'::jsonb))='{"rev":1}', 'command id scoped by account';
  perform pg_temp.login('alice');

  edit := initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',1,
    'changes','{"builder.script:Main":null,"builder.new":{"x":4}}'::jsonb);
  assert persistence.builder(edit)='{"rev":2}';
  assert persistence.builder(initial)='{"rev":1}', 'old receipt never resurrects a resource';
  page := persistence.builder(pull||'{"afterRev":1}');
  assert page->'changes'=edit->'changes' and page @> '{"rev":2,"reset":false}';
  page := persistence.builder(pull||'{"afterRev":9}');
  assert page->'changes'=(change_set||(edit->'changes')) and page @> '{"rev":2,"reset":true}';
  assert persistence.builder(pull-'generation')=page;
  assert persistence.builder(pull-'afterRev')=page;
  assert persistence.builder(pull||jsonb_build_object('generation',gen_random_uuid()))=page;
  assert persistence.journal(jsonb_build_object('action','journalPull','accountId',alice))->'changes'='{}';
  assert persistence.sync(jsonb_build_object('action','syncPull','accountId',alice))->'documents'='[]';
end $$;
reset role;

do $$
declare person uuid := current_setting('fixture.alice')::uuid;
begin
  assert (select count(*)=2 and bool_and(result=jsonb_build_object('rev',result->'rev'))
    from ops.receipts where owner_id=person);
  assert (select count(*)=2 and bool_and(changes#>>'{0,type}'='builder' and changes::text not like '%private%')
    from ops.changes where owner_id=person);
  assert (select count(*)=2 from persistence.builder_resources where owner_id=person and rev=2);
  perform ops.record_change(person,'account',person,2);
  update ops.changes set created_at=now()-interval '31 days' where owner_id=person;
  perform ops.prune_sync(person);
end $$;
set local role eagle_api;
do $$
declare
  pull jsonb := (current_setting('fixture.initial')::jsonb-array['changes','commandId','expectedRev'])
    || '{"action":"builderPull","afterRev":1}';
begin
  assert persistence.builder(pull)-'generation'=
    '{"reset":false,"rev":2,"changes":{"builder.script:Main":null,"builder.new":{"x":4}}}', 'independent of IAM events';
end $$;
reset role;

-- A workspace upload cannot change the Builder revision, leak into Builder
-- pulls or claim a Builder receipt. Both channels still share the rate limit.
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
    raise exception 'Reused builder command accepted by workspace';
  exception when sqlstate 'PT409' then null;
  end;
  layout := layout||jsonb_build_object('commandId',gen_random_uuid());
  assert persistence.workspace(layout)='{"rev":1}';
  perform pg_temp.reject_builder(initial||jsonb_build_object('commandId',layout->'commandId','expectedRev',2),'PT409');
  page := persistence.builder(pull||'{"action":"builderPull"}');
  assert page->>'rev'='2' and not (page->'changes'?'navigation');
  assert persistence.builder(initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2,
    'changes',jsonb_build_object('builder.'||repeat('x',192),'{}'::jsonb)))='{"rev":3}';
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
  assert persistence.builder(initial)='{"rev":1}', 'retry is free';
  perform pg_temp.reject_builder(initial||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2),'PT429');
end $$;
rollback to savepoint limits;

savepoint capacity;
set local role eagle_api;
do $$
declare
  edit jsonb := current_setting('fixture.initial')::jsonb||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',2);
  changes jsonb;
begin
  perform pg_temp.reject_builder(edit||jsonb_build_object('changes',jsonb_build_object('builder.large',
    jsonb_build_object('text',repeat('0',3670016)))),'PT413');
  perform pg_temp.reject_builder(edit||jsonb_build_object('changes',jsonb_build_object('builder.large',
    jsonb_build_object('text',repeat('0',3145728)))),'PT413');
  select jsonb_object_agg('builder.deleted.'||i,null::jsonb) into changes from generate_series(1,4093) i;
  assert persistence.builder(edit||jsonb_build_object('changes',changes))='{"rev":3}';
  edit := edit||jsonb_build_object('commandId',gen_random_uuid(),'expectedRev',3);
  perform pg_temp.reject_builder(edit||'{"changes":{"builder.new":null,"builder.extra":{}}}','PT413');
  assert persistence.builder(jsonb_build_object('action','builderPull','accountId',edit->'accountId'))
    #>'{changes,builder.new}'='{"x":4}', 'whole batch rolled back';
  assert persistence.builder(edit||'{"changes":{"builder.new":null}}')='{"rev":4}', 'delete at capacity';
end $$;
rollback to savepoint capacity;

-- Exercise the authenticated catalogue with two unrelated temporary users.
savepoint catalogue;
create function pg_temp.jwt(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated',
    'sub',current_setting('fixture.'||who),'session_id',current_setting('fixture.'||who||'_session'))::text,true);
end $$;
set local role authenticated;
do $$
declare
  alice uuid := current_setting('fixture.alice');
  bob uuid := current_setting('fixture.bob');
  draft jsonb := '{"name":"Test","section":"TOOLS","description":"Example","source":"must stay out"}';
  open_id uuid;
  private_id uuid;
  cover text := 'data:image/png;base64,AAAA';
  blocked text;
begin
  perform pg_temp.jwt('alice');
  perform public.eagle_team_set_username('qa'||replace(alice::text,'-',''));
  select publication_id into strict open_id from public.library_publish('open','Panel',false,0,draft,'v1','',cover);
  select publication_id into strict private_id from public.library_publish('hidden','Panel',true,0,draft,'v1');
  perform set_config('fixture.open',open_id::text,true),set_config('fixture.hidden',private_id::text,true);
  assert exists (select from public.library_sources where publication_id=private_id);
  assert exists (select from public.library_latest where publication_id=open_id and revision=1 and thumbnail_path=cover);
  foreach blocked in array array['data:image/svg+xml;base64,AAAA','https://example.invalid/x.png',
      'data:image/png;base64,'||repeat('0',500000)] loop
    begin
      perform public.library_publish('open','Panel',false,1,draft,'bad','',blocked);
      raise exception 'Unexpected thumbnail accepted';
    exception when raise_exception then
      if sqlerrm<>'Invalid thumbnail' then raise; end if;
    end;
  end loop;
  assert (select revision=2 from public.library_publish('open','Panel',false,1,draft,'v2'));
  perform pg_temp.jwt('bob');
  perform public.eagle_team_set_username('qa'||replace(bob::text,'-',''));
  assert not exists (select from public.library_sources where publication_id=private_id);
  assert not exists (select from public.library_latest l where l.publication_id in (open_id,private_id)
    and (l.draft?'source' or (l.publication_id=open_id and l.revision<>2)));
  assert (select count(*)=2 from public.library_latest where publication_id in (open_id,private_id));
  assert not exists (select from public.library_authors() where user_id=bob);
  insert into public.library_comments(publication_id,body) values(open_id,'Comment');
  assert (select count(*)=2 from public.library_authors() where user_id in (alice,bob));
end $$;
reset role;

set local role eagle_api;
do $$
declare
  bob text := current_setting('fixture.bob');
  open_id text := current_setting('fixture.open');
  private_id text := current_setting('fixture.hidden');
  item jsonb := '{"name":"Pinned","type":"Panel","version":"1.0.0","section":"TOOLS","source":"v1"}';
  pull jsonb := jsonb_build_object('action','builderPull','accountId',bob);
  write jsonb;
begin
  perform pg_temp.login('bob');
  write := jsonb_build_object('action','builderWrite','accountId',bob,'expectedRev',1,'commandId',gen_random_uuid(),
    'generation',persistence.builder(pull)->'generation','changes',jsonb_build_object(
      'builder.installations.library-'||open_id,item||jsonb_build_object('id','library-'||open_id,'publicationId',open_id),
      'builder.installations.library-'||private_id,item||jsonb_build_object('id','library-'||private_id,'publicationId',private_id)));
  assert persistence.builder(write)='{"rev":2}';
  assert persistence.builder(write)='{"rev":2}';
  perform set_config('fixture.write',write::text,true);
end $$;
reset role;

set local role authenticated;
do $$
declare
  open_id uuid := current_setting('fixture.open');
  private_id uuid := current_setting('fixture.hidden');
begin
  perform pg_temp.jwt('bob');
  assert (select count(*)=1 and bool_and(revision=1 and local_name='Pinned') from public.library_installs where publication_id=open_id);
  assert not exists (select from public.library_installs where publication_id=private_id);
  perform pg_temp.jwt('alice');
  assert not exists (select from public.library_installs where publication_id=open_id);
  assert (select installs=1 from public.library_counts() where publication_id=open_id);
end $$;
reset role;

set local role eagle_api;
do $$
declare
  item text := 'builder.installations.library-'||current_setting('fixture.open');
  write jsonb := current_setting('fixture.write')::jsonb;
  updated jsonb := (write->'changes'->item)||'{"version":"1.0.1","source":"v2"}';
begin
  perform pg_temp.login('bob');
  assert persistence.builder(write||jsonb_build_object('expectedRev',2,'commandId',gen_random_uuid(),
    'changes',jsonb_build_object(item,updated)))='{"rev":3}';
end $$;
reset role;
do $$
begin
  assert exists (select from public.library_installs where publication_id=current_setting('fixture.open')::uuid
    and user_id=current_setting('fixture.bob')::uuid and revision=2);
end $$;
set local role eagle_api;
do $$
declare
  item text := 'builder.installations.library-'||current_setting('fixture.open');
  write jsonb := current_setting('fixture.write')::jsonb;
begin
  perform pg_temp.login('bob');
  assert persistence.builder(write||jsonb_build_object('expectedRev',3,'commandId',gen_random_uuid(),
    'changes',jsonb_build_object(item,null)))='{"rev":4}';
end $$;
reset role;
do $$
begin
  assert not exists (select from public.library_installs where publication_id=current_setting('fixture.open')::uuid);
end $$;
rollback to savepoint catalogue;

update iam.accounts set status='suspended' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_builder(current_setting('fixture.initial')::jsonb,'42501');
select pg_temp.reject_builder(jsonb_build_object('action','builderPull','accountId',current_setting('fixture.alice')),'42501');
reset role;
update iam.accounts set status='active' where id=current_setting('fixture.alice')::uuid;
set local role eagle_api;
select pg_temp.reject_builder(current_setting('fixture.initial')::jsonb,'PT401');
rollback;
