-- Each workspace batch has one revision independent of the global IAM cursor.
-- Keep JSON null tombstones so even deleting the last resource preserves the
-- revision, and incremental reads never depend on the retention of ops.changes.
create table persistence.workspace_resources (
  owner_id uuid not null references iam.accounts(id),
  key text collate "C" not null check (key ~ '^[a-z][A-Za-z0-9._:-]{0,199}$'),
  rev bigint not null check (rev > 0),
  value jsonb not null check (jsonb_typeof(value) in ('object','null')),
  -- ASCII key + quotes, colon, comma, two spaces. Reserve room for deletion.
  bytes integer generated always as
    (octet_length(key)+6+greatest(4,octet_length(value::text))) stored,
  primary key (owner_id,key)
);
create index workspace_delta on persistence.workspace_resources(owner_id,rev);
alter table persistence.workspace_resources enable row level security;
revoke all on persistence.workspace_resources from public, anon, authenticated, service_role, eagle_api;
grant select,insert,update on persistence.workspace_resources to eagle_engine;
create policy workspace_read on persistence.workspace_resources for select to eagle_engine
  using (owner_id=(select iam.actor()));
create policy workspace_insert on persistence.workspace_resources for insert to eagle_engine
  with check (owner_id=(select iam.actor()));
create policy workspace_edit on persistence.workspace_resources for update to eagle_engine
  using (owner_id=(select iam.actor())) with check (owner_id=(select iam.actor()));

create function persistence.workspace(body jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  person uuid;
  head ops.sync_heads;
  verb text := body->>'action';
  version bigint;
  after_rev bigint;
  restart boolean;
  delta jsonb := body->'changes';
  cmd uuid;
  fp text;
  receipt ops.receipts;
  position bigint;
  write_time timestamptz;
  result jsonb;
  uuid_pattern constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'READ COMMITTED required' using errcode='25000';
  end if;
  perform set_config('eagle.manage','off',true), set_config('eagle.target','',true);
  select actor into person from iam.identity_at(clock_timestamp());
  if person is null then raise exception 'Session required' using errcode='PT401'; end if;
  if lower(body->>'accountId') is distinct from person::text then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if octet_length(body::text)>3670016 then
    raise exception 'Workspace request too large' using errcode='PT413';
  end if;
  if body?'generation' and coalesce(body->>'generation','') collate "C" !~ uuid_pattern then
    raise exception 'Invalid generation' using errcode='22023';
  end if;

  -- Same lock as persistence.sync. Re-check the session after any lock wait.
  select * into head from ops.sync_heads where owner_id=person for update;
  if not exists (select from iam.identity_at(clock_timestamp()) where actor=person) then
    raise exception 'Session required' using errcode='PT401';
  end if;
  if head.id is null or not exists (select from iam.accounts where id=person
      and status='active' and (expires_at is null or expires_at>clock_timestamp())) then
    raise exception 'Access denied' using errcode='42501';
  end if;

  select coalesce(max(rev),0) into version from persistence.workspace_resources where owner_id=person;
  if verb='workspacePull' then
    if body - array['action','accountId','generation','afterRev'] <> '{}'::jsonb
      or (body?'afterRev' and (jsonb_typeof(body->'afterRev')<>'number' or body->>'afterRev' !~ '^[0-9]{1,16}$')) then
      raise exception 'Invalid workspace pull' using errcode='22023';
    end if;
    after_rev := (body->>'afterRev')::bigint;
    restart := (body->>'generation')::uuid is distinct from head.generation
      or after_rev is null or after_rev>version;
    if restart then after_rev := 0; end if;
    select jsonb_build_object('generation',head.generation,'rev',version,'reset',restart,
      'changes',coalesce(jsonb_object_agg(key,value),'{}'::jsonb))
      into result from persistence.workspace_resources where owner_id=person and rev>after_rev;
  elsif verb='workspaceWrite' then
    if body - array['action','accountId','generation','commandId','expectedRev','changes'] <> '{}'::jsonb
      or not body?'generation'
      or coalesce(body->>'commandId','') collate "C" !~ uuid_pattern
      or jsonb_typeof(body->'expectedRev') is distinct from 'number'
      or body->>'expectedRev' !~ '^[0-9]{1,16}$'
      or jsonb_typeof(delta) is distinct from 'object' or delta='{}'::jsonb then
      raise exception 'Invalid workspace write' using errcode='22023';
    end if;
    if (body->>'generation')::uuid <> head.generation then
      raise exception 'Refresh required' using errcode='PT409';
    end if;
    cmd := (body->>'commandId')::uuid;
    fp := 'document:workspace:' || encode(sha256(convert_to(body::text,'UTF8')),'hex');
    select * into receipt from ops.receipts where owner_id=person
      and generation=head.generation and command_id=cmd;
    if found then
      if receipt.fingerprint<>fp or receipt.expires_at<=clock_timestamp() then
        raise exception 'Command conflict' using errcode='PT409';
      end if;
      result := receipt.result;
    else
      if (body->>'expectedRev')::bigint<>version then
        raise exception 'Revision conflict' using errcode='PT409';
      end if;
      write_time := clock_timestamp();
      if exists (select from ops.receipts where owner_id=person and fingerprint like 'document:%'
          and created_at>write_time-interval '1 minute' offset 119) then
        raise exception 'Write limit' using errcode='PT429';
      end if;
      if exists (select from jsonb_object_keys(delta) offset 4096) then
        raise exception 'Too many resources' using errcode='PT413';
      end if;
      if exists (select from jsonb_each(delta) where key collate "C" !~ '^[a-z][A-Za-z0-9._:-]{0,199}$'
          or jsonb_typeof(value) not in ('object','null')) then
        raise exception 'Invalid workspace resource' using errcode='22023';
      end if;
      version := version+1;
      insert into persistence.workspace_resources(owner_id,key,rev,value)
        select person,key,version,value from jsonb_each(delta)
        on conflict (owner_id,key) do update set rev=excluded.rev,value=excluded.value;
      -- Bound even a full pull to 3 MiB including the response envelope.
      -- Failure rolls back every row in the batch.
      if (select count(*)>4096 or sum(bytes)+128>3145728
          from persistence.workspace_resources where owner_id=person) then
        raise exception 'Workspace storage limit' using errcode='PT413';
      end if;
      position := ops.record_change(person,'workspace',head.id,version);
      result := jsonb_build_object('rev',version);
      insert into ops.receipts(owner_id,generation,command_id,fingerprint,cursor,result,created_at,expires_at)
        values(person,head.generation,cmd,fp,position,result,write_time,write_time+interval '30 days');
    end if;
  else
    raise exception 'Invalid workspace action' using errcode='22023';
  end if;

  if not exists (select from iam.identity_at(clock_timestamp()) where actor=person) then
    raise exception 'Session required' using errcode='PT401';
  end if;
  if not exists (select from iam.accounts where id=person
      and status='active' and (expires_at is null or expires_at>clock_timestamp())) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return result;
end $$;

revoke all on function persistence.workspace(jsonb) from public, anon, authenticated, service_role;
grant create on schema persistence to eagle_engine;
alter function persistence.workspace(jsonb) owner to eagle_engine;
revoke create on schema persistence from eagle_engine;
grant execute on function persistence.workspace(jsonb) to eagle_api;
