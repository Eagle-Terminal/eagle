-- Run as migration owner in an empty test database. All fixtures roll back.
-- Someone registers another person's address with a password they know. Once the
-- real owner confirms it, neither that password nor an earlier session may work.
begin isolation level read committed;
set local plpgsql.check_asserts = on;
do $$
begin
  if exists (select from iam.accounts) or exists (select from auth.users)
    then raise exception 'An empty test environment is required'; end if;
end $$;
create function pg_temp.outcome(stmt text) returns text language plpgsql as $$
begin
  execute stmt;
  return 'ok';
exception when others then return sqlstate;
end $$;
create function pg_temp.api(session text, stmt text) returns text language plpgsql as $$
declare got text;
begin
  perform set_config('eagle.actor_id','10000000-0000-4000-8000-000000000001',true),set_config('eagle.session_id',session,true);
  set local role eagle_api;
  got:=pg_temp.outcome(stmt);
  reset role;
  return got;
end $$;

insert into auth.users(id,email,encrypted_password,is_anonymous) values
  ('10000000-0000-4000-8000-000000000001','victim@example.invalid','chosen by someone else',false);
insert into auth.sessions(id,user_id,created_at) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',clock_timestamp()-interval '1 minute');

do $$
declare
  me uuid:='10000000-0000-4000-8000-000000000001';
  state text:='select iam.access_state()';
  register text:='select iam.command(''{"action":"register","commandId":"40000000-0000-4000-8000-000000000001"}'')';
begin
  -- Other updates keep the password. It is worthless until the address is confirmed.
  update auth.users set raw_user_meta_data='{"role":"owner"}' where id=me;
  assert (select encrypted_password from auth.users where id=me)='chosen by someone else','unrelated updates change nothing';
  assert pg_temp.api('20000000-0000-4000-8000-000000000001',state)='PT401','unconfirmed';

  update auth.users set email_confirmed_at=clock_timestamp() where id=me;
  assert (select encrypted_password is null from auth.users where id=me),'confirmation discards the earlier password';
  assert pg_temp.api('20000000-0000-4000-8000-000000000001',state)='PT401','earlier session';
  assert pg_temp.api('20000000-0000-4000-8000-000000000001',register)='PT401','earlier session cannot register';

  insert into auth.sessions(id,user_id,created_at) values ('20000000-0000-4000-8000-000000000002',me,clock_timestamp());
  assert pg_temp.api('20000000-0000-4000-8000-000000000002',register)='ok','the owner of the address registers';

  -- The password chosen by the real owner survives later updates and a repeated confirmation.
  update auth.users set encrypted_password='chosen by the owner' where id=me;
  update auth.users set email_confirmed_at=clock_timestamp()-interval '1 second',raw_user_meta_data='{}' where id=me;
  assert (select encrypted_password from auth.users where id=me)='chosen by the owner','confirmed password is kept';

  -- An identity cannot move to an address that belongs to someone else.
  assert pg_temp.outcome('update auth.users set email=''other@example.invalid''')='42501','address change';
  assert pg_temp.outcome('update auth.users set email=null')='42501','address removal';
  assert pg_temp.outcome('update auth.users set email=''VICTIM@example.invalid''')='ok','same address';
  insert into auth.users(id,is_anonymous) values ('10000000-0000-4000-8000-000000000002',true);
  assert pg_temp.outcome('update auth.users set email=''third@example.invalid'' where is_anonymous')='42501','anonymous conversion';
  assert pg_temp.outcome('update auth.users set email=''hash'',deleted_at=now() where not is_anonymous')='ok','operator soft delete';
end $$;
rollback;
