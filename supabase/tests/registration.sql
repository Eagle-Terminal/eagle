-- Run as migration owner in an empty test database. All fixtures roll back.
-- One person goes through registration, approval, suspension, reinstatement
-- and revocation. Every private surface must follow each state at once.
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
-- Returns the SQLSTATE of a statement, or 'ok'. Its effects always roll back.
create function pg_temp.outcome(stmt text) returns text language plpgsql as $$
begin
  begin
    execute stmt;
    raise exception 'rollback' using errcode='ZZ000';
  exception when others then
    return case when sqlstate='ZZ000' then 'ok' else sqlstate end;
  end;
end $$;
-- server = expected result for the API login, data_api = for PostgREST.
create function pg_temp.surfaces(label text, server text, data_api text, sid text default null) returns void language plpgsql as $$
declare
  me text := '10000000-0000-4000-8000-000000000002';
  stmt text; got text;
begin
  perform pg_temp.login('2',sid);
  set local role eagle_api;
  assert iam.can_access()=(server='ok'), label||': market data gate';
  foreach stmt in array array[
    format('select persistence.sync(%L)',jsonb_build_object('action','syncPull','accountId',me)),
    format('select persistence.workspace(%L)',jsonb_build_object('action','workspacePull','accountId',me)),
    format('select persistence.journal(%L)',jsonb_build_object('action','journalPull','accountId',me)),
    format('select persistence.builder(%L)',jsonb_build_object('action','builderPull','accountId',me)),
    'select iam.command(''{"action":"changes"}'')'] loop
    got := pg_temp.outcome(stmt);
    assert got=server, label||': '||got||' for '||stmt;
  end loop;
  reset role;
  set local role authenticated;
  foreach stmt in array array[
    'select public.eagle_team_profile()',
    'select public.eagle_team_set_username(''second'')',
    'select * from public.library_counts()',
    'select * from public.library_my_projects()',
    'select * from public.library_authors()',
    'select * from public.library_publications',
    'select * from public.library_releases',
    'select * from public.library_sources',
    'select * from public.library_latest',
    'insert into public.library_favorites(publication_id) select current_setting(''fixture.publication'')::uuid',
    'insert into public.library_comments(publication_id,body) select current_setting(''fixture.publication'')::uuid,''hello'''] loop
    got := pg_temp.outcome(stmt);
    assert got=data_api, label||': '||got||' for '||stmt;
  end loop;
  reset role;
end $$;

insert into auth.users(id,email,email_confirmed_at,is_anonymous,raw_user_meta_data) values
  ('10000000-0000-4000-8000-000000000001','first@example.invalid',now(),false,'{}'),
  ('10000000-0000-4000-8000-000000000002','second@example.invalid',null,false,'{"role":"owner","is_admin":true,"approved":true}');
insert into auth.sessions(id,user_id,created_at) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',clock_timestamp()),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',clock_timestamp());
select pg_temp.login('1');
set local role eagle_api;
select iam.command(jsonb_build_object('action','register','commandId',gen_random_uuid()));
reset role;
select iam.bootstrap_owner('10000000-0000-4000-8000-000000000001');
set local role authenticated;
select public.eagle_team_set_username('first');
select set_config('fixture.publication',publication_id::text,true) from public.library_publish('open','Indicator',false,0,
  '{"name":"Open","section":"TOOLS","description":"x"}','source');
reset role;

select pg_temp.surfaces('unconfirmed','PT401','42501');
update auth.users set email_confirmed_at=now() where id='10000000-0000-4000-8000-000000000002';
select pg_temp.surfaces('unregistered','42501','42501');
select pg_temp.login('2');
set local role eagle_api;
select iam.command(jsonb_build_object('action','register','commandId',gen_random_uuid()));
do $$ begin
  assert iam.access_state()#>>'{account,status}'='pending' and iam.access_state()#>>'{account,role}'='member';
end $$;
reset role;
select pg_temp.surfaces('pending','42501','42501');
select pg_temp.admin('approve',1);
-- Approval opens Eagle for the session that was already waiting.
select pg_temp.surfaces('approved','ok','ok');
select pg_temp.admin('suspend',2);
select pg_temp.surfaces('suspended','42501','42501');
select pg_temp.admin('approve',3);
select pg_temp.surfaces('old session after reinstatement','PT401','42501');
insert into auth.sessions(id,user_id,created_at)
  values ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',clock_timestamp());
select pg_temp.surfaces('reinstated','ok','ok','30000000-0000-4000-8000-000000000002');
select pg_temp.admin('revoke',4);
select pg_temp.surfaces('revoked','42501','42501','30000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,created_at)
  values ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002',clock_timestamp());
select pg_temp.surfaces('revoked with a new login','42501','42501','30000000-0000-4000-8000-000000000003');
rollback;
