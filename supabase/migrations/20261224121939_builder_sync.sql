-- Private builder records must never be returned by a workspace pull.
-- Mirror its wire protocol in a separate table and static SQL entry point:
-- no migration of prior rows and no caller-controlled table identifiers.
create table persistence.builder_resources (
  owner_id uuid not null references iam.accounts(id),
  key text collate "C" not null check (
    octet_length(key) <= 200 and key ~ '^builder[.][A-Za-z0-9._:-]+$'
  ),
  rev bigint not null check (rev > 0),
  value jsonb not null check (jsonb_typeof(value) in ('object','null')),
  -- ASCII key + quotes, colon, comma, two spaces. Reserve room for deletion.
  bytes integer generated always as
    (octet_length(key)+6+greatest(4,octet_length(value::text))) stored,
  primary key (owner_id,key)
);
create index builder_delta on persistence.builder_resources(owner_id,rev);
alter table persistence.builder_resources enable row level security;
revoke all on persistence.builder_resources from public, anon, authenticated, service_role, eagle_api;
grant select,insert,update on persistence.builder_resources to eagle_engine;
create policy builder_read on persistence.builder_resources for select to eagle_engine
  using (owner_id=(select iam.actor()));
create policy builder_insert on persistence.builder_resources for insert to eagle_engine
  with check (owner_id=(select iam.actor()));
create policy builder_edit on persistence.builder_resources for update to eagle_engine
  using (owner_id=(select iam.actor())) with check (owner_id=(select iam.actor()));

create function persistence.builder(body jsonb) returns jsonb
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
    raise exception 'Builder request too large' using errcode='PT413';
  end if;
  if body?'generation' and coalesce(body->>'generation','') collate "C" !~ uuid_pattern then
    raise exception 'Invalid generation' using errcode='22023';
  end if;

  -- All channels share the per-account lock, write rate and receipts.
  -- Revisions and resource quotas remain independent for each channel.
  select * into head from ops.sync_heads where owner_id=person for update;
  if not exists (select from iam.identity_at(clock_timestamp()) where actor=person) then
    raise exception 'Session required' using errcode='PT401';
  end if;
  if head.id is null or not exists (select from iam.accounts where id=person
      and status='active' and (expires_at is null or expires_at>clock_timestamp())) then
    raise exception 'Access denied' using errcode='42501';
  end if;

  select coalesce(max(rev),0) into version from persistence.builder_resources where owner_id=person;
  if verb='builderPull' then
    if body - array['action','accountId','generation','afterRev'] <> '{}'::jsonb
      or (body?'afterRev' and (jsonb_typeof(body->'afterRev')<>'number' or body->>'afterRev' !~ '^[0-9]{1,16}$')) then
      raise exception 'Invalid builder pull' using errcode='22023';
    end if;
    after_rev := (body->>'afterRev')::bigint;
    restart := (body->>'generation')::uuid is distinct from head.generation
      or after_rev is null or after_rev>version;
    if restart then after_rev := 0; end if;
    select jsonb_build_object('generation',head.generation,'rev',version,'reset',restart,
      'changes',coalesce(jsonb_object_agg(key,value),'{}'::jsonb))
      into result from persistence.builder_resources where owner_id=person and rev>after_rev;
  elsif verb='builderWrite' then
    if body - array['action','accountId','generation','commandId','expectedRev','changes'] <> '{}'::jsonb
      or not body?'generation'
      or coalesce(body->>'commandId','') collate "C" !~ uuid_pattern
      or jsonb_typeof(body->'expectedRev') is distinct from 'number'
      or body->>'expectedRev' !~ '^[0-9]{1,16}$'
      or jsonb_typeof(delta) is distinct from 'object' or delta='{}'::jsonb then
      raise exception 'Invalid builder write' using errcode='22023';
    end if;
    if (body->>'generation')::uuid <> head.generation then
      raise exception 'Refresh required' using errcode='PT409';
    end if;
    cmd := (body->>'commandId')::uuid;
    fp := 'document:builder:' || encode(sha256(convert_to(body::text,'UTF8')),'hex');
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
      if exists (select from jsonb_each(delta) where octet_length(key)>200
          or key collate "C" !~ '^builder[.][A-Za-z0-9._:-]+$'
          or jsonb_typeof(value) not in ('object','null')) then
        raise exception 'Invalid builder resource' using errcode='22023';
      end if;
      version := version+1;
      insert into persistence.builder_resources(owner_id,key,rev,value)
        select person,key,version,value from jsonb_each(delta)
        on conflict (owner_id,key) do update set rev=excluded.rev,value=excluded.value;
      -- Bound even a full pull to 3 MiB including the response envelope.
      -- Failure rolls back every row in the batch.
      if (select count(*)>4096 or sum(bytes)+128>3145728
          from persistence.builder_resources where owner_id=person) then
        raise exception 'Builder storage limit' using errcode='PT413';
      end if;
      -- Only the owner's cursor, revision and opaque head ID are recorded.
      position := ops.record_change(person,'builder',head.id,version);
      result := jsonb_build_object('rev',version);
      insert into ops.receipts(owner_id,generation,command_id,fingerprint,cursor,result,created_at,expires_at)
        values(person,head.generation,cmd,fp,position,result,write_time,write_time+interval '30 days');
    end if;
  else
    raise exception 'Invalid builder action' using errcode='22023';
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

revoke all on function persistence.builder(jsonb) from public, anon, authenticated, service_role;
grant create on schema persistence to eagle_engine;
alter function persistence.builder(jsonb) owner to eagle_engine;
revoke create on schema persistence from eagle_engine;
grant execute on function persistence.builder(jsonb) to eagle_api;

-- Query the current catalogue without downloading past releases or any source.
create view public.library_latest with (security_invoker = true) as
  select distinct on (publication_id) publication_id, revision, draft, thumbnail_path
  from public.library_releases order by publication_id, revision desc;
revoke all on public.library_latest from public, anon, authenticated, service_role;
grant select on public.library_latest to authenticated;

-- Only the public handles of actual contributors are needed. Do not expose
-- private profiles, e-mails, or a directory of users who have not contributed.
create function eagle_rpc.library_authors() returns table (user_id uuid, username text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username from eagle_team.profiles p
  where (select eagle_rpc.member_id()) is not null
    and (exists (select from public.library_publications t where t.author_id=p.id)
      or exists (select from public.library_comments c where c.user_id=p.id))
$$;
create function public.library_authors() returns table (user_id uuid, username text)
language sql stable security invoker set search_path = '' as $$
  select * from eagle_rpc.library_authors()
$$;
revoke all on function eagle_rpc.library_authors(), public.library_authors()
  from public, anon, authenticated, service_role;
grant execute on function eagle_rpc.library_authors(), public.library_authors() to authenticated;

-- Keep the existing RPC signature, revision check, ownership mapping, draft
-- allowlist and release history. Inline raster covers need no Storage bucket.
create or replace function eagle_rpc.library_publish(
  project_key text, kind text, protected boolean, expected_revision integer,
  draft jsonb, source text, note text default '', thumbnail_path text default null
) returns table (publication_id uuid, revision integer)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := eagle_rpc.member_id();
  pub public.library_publications%rowtype;
  current_revision integer;
begin
  if octet_length(draft::text) > 250000 then raise exception 'Publication too large'; end if;
  if thumbnail_path is not null and (
    octet_length(thumbnail_path)>500000 or not (
      (thumbnail_path collate "C" ~ '^[a-z0-9-]+/[a-zA-Z0-9_-]+[.](png|jpeg|webp)$'
       and split_part(thumbnail_path, '/', 1) = actor::text)
      or thumbnail_path collate "C" ~ '^data:image/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$'
    )
  ) then raise exception 'Invalid thumbnail'; end if;
  select p.* into pub from eagle_private.library_projects l
    join public.library_publications p on p.id = l.publication_id
    where l.author_id = actor and l.project_key = library_publish.project_key for update of p;
  if not found then
    if expected_revision is distinct from 0 then raise exception 'Publication changed'; end if;
    insert into public.library_publications(author_id, kind, protected)
      values (actor, kind, protected) returning * into pub;
    insert into eagle_private.library_projects values (actor, project_key, pub.id);
  elsif pub.kind is distinct from kind or pub.protected is distinct from protected then
    raise exception 'Publication type and access are fixed';
  end if;
  select coalesce(max(r.revision), 0) into current_revision from public.library_releases r where r.publication_id = pub.id;
  if current_revision is distinct from expected_revision then raise exception 'Publication changed'; end if;
  insert into public.library_releases(publication_id, revision, draft, note, thumbnail_path)
    values (pub.id, current_revision + 1,
      jsonb_build_object('name',draft->>'name','section',draft->>'section','protected',protected,
        'description',draft->>'description','tags',coalesce(draft->'tags','[]'::jsonb),
        'instructions',coalesce(draft->>'instructions',''),'notes',coalesce(draft->>'notes',''),
        'legendTitle',coalesce(draft->>'legendTitle',''),'legend',coalesce(draft->'legend','[]'::jsonb),
        'sections',coalesce(draft->'sections','[]'::jsonb)),
      coalesce(nullif(btrim(note),''),case when current_revision = 0 then 'First release.' else 'Updated publication.' end),
      thumbnail_path);
  insert into public.library_sources values (pub.id, current_revision + 1, source);
  perform eagle_rpc.member_id(); -- Recheck after waiting for a competing release.
  return query select pub.id, current_revision + 1;
end;
$$;

-- One installation per viewer and publication. Only the authenticated private
-- sync can create or change the mirror. The release itself stays immutable.
revoke insert, delete, update (revision, local_name, section)
  on public.library_installs from authenticated;

create function eagle_private.sync_builder_install() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  publication uuid := right(new.key,36)::uuid;
  release_revision integer;
  doc jsonb := new.value;
begin
  if doc='null'::jsonb then
    delete from public.library_installs where user_id=new.owner_id and publication_id=publication;
    return null;
  end if;
  -- Ignore legacy installations and unpublished copies. Check visibility
  -- before reading sources so a protected release cannot be probed by others.
  if not exists (select from public.library_publications p where p.id=publication
      and (not p.protected or p.author_id=new.owner_id) and p.kind=doc->>'type') then
    return null;
  end if;
  if doc->>'publicationId' is distinct from publication::text
      or doc->>'id' is distinct from 'library-'||publication::text
      or coalesce(doc->>'section','') not in ('CORE','VISUALIZATIONS','RESEARCH','ON-CHAIN','JOURNAL','TOOLS')
      or length(btrim(coalesce(doc->>'name',''))) not between 1 and 80 then
    return null;
  end if;
  select s.revision into release_revision from public.library_sources s
    where s.publication_id=publication and doc->>'version'='1.0.'||(s.revision-1)::text
      and s.source=doc->>'source';
  if not found then return null; end if;
  insert into public.library_installs(user_id,publication_id,revision,local_name,section)
    values(new.owner_id,publication,release_revision,doc->>'name',doc->>'section')
    on conflict (user_id,publication_id) do update
      set revision=excluded.revision,local_name=excluded.local_name,section=excluded.section;
  return null;
end $$;
revoke all on function eagle_private.sync_builder_install() from public, anon, authenticated, service_role;
create trigger sync_builder_install after insert or update on persistence.builder_resources
  for each row when (new.key ~ '^builder[.]installations[.]library-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
  execute function eagle_private.sync_builder_install();
