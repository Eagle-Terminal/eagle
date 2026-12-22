create or replace function eagle_team.valid_content(content jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(content) = 'object'
    and content->>'kind' in ('note', 'watchlist', 'metrics', 'thesis')
    and jsonb_typeof(content->'title') = 'string' and char_length(content->>'title') between 1 and 160
    and jsonb_typeof(content->'text') = 'string' and char_length(content->>'text') <= 365000
    and octet_length(content::text) <= 1500000, false);
$$;

create table eagle_team.thesis_reviews (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references eagle_team.library on delete cascade,
  reviewer_id uuid references eagle_team.profiles on delete set null,
  decision text not null check (decision in ('Approved', 'Changes requested', 'Declined')),
  comment text not null check (char_length(comment) between 1 and 2000),
  reviewed_at timestamptz not null default clock_timestamp()
);
create index eagle_team_thesis_reviews_item on eagle_team.thesis_reviews (library_id, reviewed_at, id);
create index eagle_team_thesis_reviewer on eagle_team.thesis_reviews (reviewer_id);
alter table eagle_team.thesis_reviews enable row level security;
revoke all on eagle_team.thesis_reviews from public, anon, authenticated, service_role;

create function eagle_rpc.eagle_team_thesis_reviews(item_id uuid, decision text default null, comment text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare viewer uuid := eagle_team.actor(); viewer_role text;
begin
  if decision is not null then
    perform 1 from eagle_team.teams t join eagle_team.library l on l.team_id = t.id
      where l.id = item_id for update of t;
    perform eagle_team.actor();
  end if;
  select member_access.role_name into viewer_role
  from eagle_team.library l
  cross join lateral (select eagle_team.role_for(viewer, l.team_id) as role_name) member_access
  where l.id = item_id and l.content->>'kind' = 'thesis' and member_access.role_name is not null
    and (member_access.role_name = 'Manager' or l.owner_id = viewer or l.everyone or member_access.role_name = any(l.roles) or viewer = any(l.people));

  if viewer_role is null or (decision is not null and viewer_role <> 'Manager') then
    raise exception 'Thesis review access denied' using errcode = '42501';
  end if;
  if decision is not null then
    insert into eagle_team.thesis_reviews (library_id, reviewer_id, decision, comment)
      values (item_id, viewer, decision, btrim(comment));
  end if;

  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', r.id, 'actor', coalesce('@' || p.username, 'Former member'), 'action', r.decision,
    'comment', r.comment, 'at', to_char(r.reviewed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ) order by r.reviewed_at, r.id)
  from eagle_team.thesis_reviews r left join eagle_team.profiles p on p.id = r.reviewer_id
  where r.library_id = item_id), '[]'::jsonb);
end;
$$;

-- Only invoker wrappers live in the Data API schema. The same IAM checks
-- protect the underlying implementations even for direct SQL calls.
create function public.eagle_team_thesis_reviews(item_id uuid, decision text default null, comment text default null) returns jsonb
language sql security invoker set search_path = '' as $$
  select eagle_rpc.eagle_team_thesis_reviews($1, $2, $3);
$$;

revoke all on function eagle_rpc.eagle_team_thesis_reviews(uuid,text,text),
  public.eagle_team_thesis_reviews(uuid,text,text)
  from public, anon, authenticated, service_role;
grant execute on function eagle_rpc.eagle_team_thesis_reviews(uuid,text,text),
  public.eagle_team_thesis_reviews(uuid,text,text)
  to authenticated;
