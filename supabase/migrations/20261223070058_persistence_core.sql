-- Phase 3. Only the server login can call sync. No Data API entry point.
create schema persistence;
revoke all on schema persistence from public, anon, authenticated, service_role;
grant usage on schema persistence to eagle_api, eagle_engine;

-- Keep a key's last revision permanently, even after deletion (JSON null).
-- Reserve at least the four bytes of JSON null, so deletion is always possible.
-- Scanning stored byte counts for a quota check never fetches toasted values.
create table persistence.documents (
  owner_id uuid not null references iam.accounts(id),
  key text collate "C" not null check (key ~ '^[a-z][a-z0-9._:-]{0,127}$'),
  id uuid not null default gen_random_uuid(),
  rev bigint not null check (rev > 0),
  cursor bigint not null check (cursor > 0),
  value jsonb not null check (jsonb_typeof(value) in ('object','null')),
  bytes integer generated always as (greatest(4,octet_length(value::text))) stored check (bytes <= 65536),
  primary key (owner_id,key),
  unique (owner_id,cursor)
);
alter table persistence.documents enable row level security;
revoke all on persistence.documents from public, anon, authenticated, service_role, eagle_api;
grant select,insert,update on persistence.documents to eagle_engine;
create policy document_read on persistence.documents for select to eagle_engine
  using (owner_id=(select iam.actor()));
create policy document_insert on persistence.documents for insert to eagle_engine
  with check (owner_id=(select iam.actor()));
create policy document_edit on persistence.documents for update to eagle_engine
  using (owner_id=(select iam.actor())) with check (owner_id=(select iam.actor()));

-- Distinguish document receipts from IAM receipts without storing keys or payloads.
create index receipts_document_rate on ops.receipts(owner_id,created_at)
  where fingerprint like 'document:%';

create function persistence.sync(body jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  person uuid;
  head ops.sync_heads;
  verb text := body->>'action';
  after_cursor bigint;
  restart boolean;
  doc_key text := body->>'key';
  payload jsonb := body->'value';
  expected bigint;
  cmd uuid;
  fp text;
  receipt ops.receipts;
  entity uuid;
  version bigint;
  old_bytes integer;
  position bigint;
  write_time timestamptz;
  result jsonb;
begin
  -- Fresh snapshots after lock waits are essential for revocation checks.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'READ COMMITTED required' using errcode='25000';
  end if;
  perform set_config('eagle.manage','off',true), set_config('eagle.target','',true);
  select actor into person from iam.identity_at(clock_timestamp());
  if person is null then raise exception 'Session required' using errcode='PT401'; end if;
  if lower(body->>'accountId') is distinct from person::text then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if verb is null or verb not in ('syncPull','syncWrite') then
    raise exception 'Invalid sync action' using errcode='22023';
  end if;

  -- Same lock order as IAM. This serializes quota checks, revision comparisons,
  -- receipt lookups and page reads with writes and account status changes.
  select * into head from ops.sync_heads where owner_id=person for update;
  if not exists (select from iam.identity_at(clock_timestamp()) where actor=person) then
    raise exception 'Session required' using errcode='PT401';
  end if;
  if head.id is null or not exists (select from iam.accounts where id=person
      and status='active' and (expires_at is null or expires_at>clock_timestamp())) then
    raise exception 'Access denied' using errcode='42501';
  end if;

  if verb='syncPull' then
    if body - array['action','accountId','generation','cursor'] <> '{}'::jsonb
      or (body?'cursor' and (jsonb_typeof(body->'cursor')<>'number' or body->>'cursor' !~ '^[0-9]{1,16}$'))
      or (body?'generation' and jsonb_typeof(body->'generation')<>'string') then
      raise exception 'Invalid pull' using errcode='22023';
    end if;
    after_cursor := (body->>'cursor')::bigint;
    restart := (body->>'generation')::uuid is distinct from head.generation
      or after_cursor is null or after_cursor>head.cursor;
    if restart then after_cursor := 0; end if;
    -- The ninth row only signals another page. Skip unrelated IAM events at
    -- the end. Pruning ops.changes cannot remove a document or its tombstone.
    with page as (
      select key,rev,value,cursor,row_number() over (order by cursor) as n
      from persistence.documents where owner_id=person and cursor>after_cursor
      order by cursor limit 9
    )
    select jsonb_build_object('generation',head.generation,'reset',restart,'more',count(*)>8,
      'cursor',case when count(*)>8 then max(cursor) filter (where n<=8) else head.cursor end,
      'documents',coalesce(jsonb_agg(jsonb_build_object('key',key,'rev',rev,'value',value)
        order by cursor) filter (where n<=8),'[]'::jsonb))
      into result from page;
  else
    if body - array['action','accountId','generation','commandId','key','expectedRev','value'] <> '{}'::jsonb
      or jsonb_typeof(body->'commandId') is distinct from 'string'
      or jsonb_typeof(body->'generation') is distinct from 'string'
      or jsonb_typeof(body->'key') is distinct from 'string'
      or doc_key collate "C" !~ '^[a-z][a-z0-9._:-]{0,127}$'
      or jsonb_typeof(body->'expectedRev') is distinct from 'number'
      or body->>'expectedRev' !~ '^[0-9]{1,16}$'
      or payload is null or jsonb_typeof(payload) not in ('object','null') then
      raise exception 'Invalid write' using errcode='22023';
    end if;
    if octet_length(payload::text)>65536 then
      raise exception 'Value too large' using errcode='PT413';
    end if;
    if (body->>'generation')::uuid <> head.generation then
      raise exception 'Refresh required' using errcode='PT409';
    end if;
    expected := (body->>'expectedRev')::bigint;
    cmd := (body->>'commandId')::uuid;
    fp := 'document:' || encode(sha256(convert_to(body::text,'UTF8')),'hex');
    select * into receipt from ops.receipts where owner_id=person
      and generation=head.generation and command_id=cmd;
    if found then
      if receipt.fingerprint<>fp or receipt.expires_at<=clock_timestamp() then
        raise exception 'Command conflict' using errcode='PT409';
      end if;
      result := receipt.result;
    else
      select id,rev,bytes into entity,version,old_bytes
        from persistence.documents where owner_id=person and key=doc_key;
      if expected<>coalesce(version,0) then
        raise exception 'Revision conflict' using errcode='PT409';
      end if;
      write_time := clock_timestamp();
      if exists (select from ops.receipts where owner_id=person and fingerprint like 'document:%'
          and created_at>write_time-interval '1 minute' offset 119) then
        raise exception 'Write limit' using errcode='PT429';
      end if;
      if (select (entity is null and count(*)>=1024)
          or coalesce(sum(bytes),0)-coalesce(old_bytes,0)+greatest(4,octet_length(payload::text))>8388608
          from persistence.documents where owner_id=person) then
        raise exception 'Account storage limit' using errcode='PT413';
      end if;
      entity := coalesce(entity,gen_random_uuid());
      version := expected+1;
      position := ops.record_change(person,'document',entity,version);
      insert into persistence.documents(owner_id,key,id,rev,cursor,value)
        values(person,doc_key,entity,version,position,payload)
        on conflict (owner_id,key) do update
          set rev=excluded.rev,cursor=excluded.cursor,value=excluded.value;
      result := jsonb_build_object('rev',version);
      insert into ops.receipts(owner_id,generation,command_id,fingerprint,cursor,result,created_at,expires_at)
        values(person,head.generation,cmd,fp,position,result,write_time,write_time+interval '30 days');
    end if;
  end if;

  -- Any late revocation rolls back the document, change and receipt together.
  if not exists (select from iam.identity_at(clock_timestamp()) where actor=person) then
    raise exception 'Session required' using errcode='PT401';
  end if;
  if not exists (select from iam.accounts where id=person
      and status='active' and (expires_at is null or expires_at>clock_timestamp())) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return result;
end $$;

revoke all on function persistence.sync(jsonb) from public, anon, authenticated, service_role;
grant create on schema persistence to eagle_engine;
alter function persistence.sync(jsonb) owner to eagle_engine;
revoke create on schema persistence from eagle_engine;
grant execute on function persistence.sync(jsonb) to eagle_api;
