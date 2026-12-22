create schema if not exists eagle_private;
revoke all on schema eagle_private from public, anon, authenticated, service_role;

create table public.library_publications (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('Panel','Indicator','Metric')),
  protected boolean not null,
  created_at timestamptz not null default now(),
  unique (id, author_id)
);
create index library_by_author on public.library_publications (author_id, created_at desc);

create table eagle_private.library_projects (
  author_id uuid not null,
  project_key text not null check (length(project_key) between 1 and 256),
  publication_id uuid not null unique,
  primary key (author_id, project_key),
  foreign key (publication_id, author_id) references public.library_publications(id, author_id) on delete cascade
);

create table public.library_releases (
  publication_id uuid not null references public.library_publications(id) on delete cascade,
  revision integer not null check (revision > 0),
  draft jsonb not null check (jsonb_typeof(draft) = 'object'
    and length(btrim(coalesce(draft->>'name',''))) between 1 and 80
    and length(btrim(coalesce(draft->>'description',''))) > 0
    and jsonb_typeof(draft->'tags') = 'array'
    and jsonb_typeof(draft->'legend') = 'array'
    and jsonb_typeof(draft->'sections') = 'array'
    and coalesce(draft->>'section','') in ('CORE','VISUALIZATIONS','RESEARCH','ON-CHAIN','JOURNAL','TOOLS')),
  thumbnail_path text,
  note text not null check (length(note) <= 500),
  released_at timestamptz not null default now(),
  primary key (publication_id, revision)
);
create index library_by_release on public.library_releases (released_at desc);

-- Never include the source in a feed, comment, or install record. A protected
-- version needs a server-side execution service for non-authors.
create table public.library_sources (
  publication_id uuid not null,
  revision integer not null,
  source text not null check (length(btrim(source)) > 0 and length(source) <= 100000),
  primary key (publication_id, revision),
  foreign key (publication_id, revision) references public.library_releases on delete cascade
);

create table public.library_installs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  publication_id uuid not null,
  revision integer not null,
  local_name text not null check (length(btrim(local_name)) between 1 and 80),
  section text not null check (section in ('CORE','VISUALIZATIONS','RESEARCH','ON-CHAIN','JOURNAL','TOOLS')),
  primary key (user_id, publication_id),
  foreign key (publication_id, revision) references public.library_releases on delete cascade
);
create index library_installs_by_release on public.library_installs (publication_id, revision);

create table public.library_favorites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  publication_id uuid not null references public.library_publications(id) on delete cascade,
  primary key (user_id, publication_id)
);
create index library_favorites_by_publication on public.library_favorites (publication_id);

create table public.library_follows (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  primary key (user_id, author_id),
  check (user_id <> author_id)
);
create index library_follows_by_author on public.library_follows (author_id);

create table public.library_comments (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.library_publications(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index library_discussion on public.library_comments (publication_id, created_at desc);
create index library_comments_by_user on public.library_comments (user_id);

alter table eagle_private.library_projects enable row level security;
alter table public.library_publications enable row level security;
alter table public.library_releases enable row level security;
alter table public.library_sources enable row level security;
alter table public.library_installs enable row level security;
alter table public.library_favorites enable row level security;
alter table public.library_follows enable row level security;
alter table public.library_comments enable row level security;

revoke all on eagle_private.library_projects, public.library_publications, public.library_releases,
  public.library_sources, public.library_installs, public.library_favorites,
  public.library_follows, public.library_comments from public, anon, authenticated, service_role;

grant select on public.library_publications, public.library_releases, public.library_sources,
  public.library_installs, public.library_favorites, public.library_follows, public.library_comments to authenticated;
grant insert, delete on public.library_installs, public.library_favorites, public.library_follows to authenticated;
grant update (revision, local_name, section) on public.library_installs to authenticated;
grant insert (publication_id, body), delete on public.library_comments to authenticated;

-- Require an active account and live Auth session on every direct table
-- operation, in addition to the ownership and visibility policies below.
do $$
declare rel text;
begin
  foreach rel in array array['library_publications','library_releases','library_sources',
      'library_installs','library_favorites','library_follows','library_comments'] loop
    execute format('create policy require_active_member on public.%I as restrictive for all to authenticated
      using ((select eagle_rpc.member_id()) is not null)
      with check ((select eagle_rpc.member_id()) is not null)', rel);
  end loop;
end;
$$;

create policy publications_read on public.library_publications for select to authenticated using (true);
create policy releases_read on public.library_releases for select to authenticated using (true);
create policy source_read on public.library_sources for select to authenticated using (
  exists (select 1 from public.library_publications p where p.id = publication_id
    and (not p.protected or p.author_id = (select auth.uid())))
);
create policy installations_self on public.library_installs to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy favorites_self on public.library_favorites to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy follows_self on public.library_follows to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid())
    and exists (select 1 from public.library_publications p where p.author_id = library_follows.author_id));
create policy comments_read on public.library_comments for select to authenticated using (true);
create policy comments_create on public.library_comments for insert to authenticated with check (user_id = (select auth.uid()));
create policy comments_delete on public.library_comments for delete to authenticated using (user_id = (select auth.uid()));

-- Serialize competing author updates and reject stale edits. Revision 1 maps to
-- v1.0.0. An install remains pinned to its chosen revision until explicitly updated.
create function eagle_rpc.library_publish(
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
  if thumbnail_path is not null and (thumbnail_path !~ '^[a-z0-9-]+/[a-zA-Z0-9_-]+[.](png|jpeg|webp)$'
    or split_part(thumbnail_path, '/', 1) <> actor::text) then raise exception 'Invalid thumbnail'; end if;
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

create function eagle_rpc.library_my_projects()
returns table (project_key text, publication_id uuid)
language sql stable security definer set search_path = '' as $$
  select l.project_key, l.publication_id from eagle_private.library_projects l where l.author_id = (select eagle_rpc.member_id())
$$;
create function eagle_rpc.library_counts()
returns table (publication_id uuid, installs bigint, stars bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, (select count(*) from public.library_installs i where i.publication_id = p.id),
    (select count(*) from public.library_favorites f where f.publication_id = p.id)
  from public.library_publications p where (select eagle_rpc.member_id()) is not null
$$;

-- Only invoker wrappers live in the Data API schema. The same IAM checks
-- protect the underlying implementations even for direct SQL calls.
create function public.library_publish(
  project_key text, kind text, protected boolean, expected_revision integer,
  draft jsonb, source text, note text default '', thumbnail_path text default null
) returns table (publication_id uuid, revision integer)
language sql security invoker set search_path = '' as $$
  select * from eagle_rpc.library_publish($1, $2, $3, $4, $5, $6, $7, $8);
$$;
create function public.library_my_projects() returns table (project_key text, publication_id uuid)
language sql stable security invoker set search_path = '' as $$
  select * from eagle_rpc.library_my_projects();
$$;
create function public.library_counts() returns table (publication_id uuid, installs bigint, stars bigint)
language sql stable security invoker set search_path = '' as $$
  select * from eagle_rpc.library_counts();
$$;

revoke all on function eagle_rpc.library_publish(text,text,boolean,integer,jsonb,text,text,text),
  eagle_rpc.library_my_projects(),
  eagle_rpc.library_counts(),
  public.library_publish(text,text,boolean,integer,jsonb,text,text,text),
  public.library_my_projects(),
  public.library_counts()
  from public, anon, authenticated, service_role;
grant execute on function eagle_rpc.library_publish(text,text,boolean,integer,jsonb,text,text,text),
  eagle_rpc.library_my_projects(),
  eagle_rpc.library_counts(),
  public.library_publish(text,text,boolean,integer,jsonb,text,text,text),
  public.library_my_projects(),
  public.library_counts()
  to authenticated;
