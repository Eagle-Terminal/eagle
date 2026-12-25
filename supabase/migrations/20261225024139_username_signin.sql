-- Resolve a Team handle for the server-only password sign-in route.
-- The Auth provider still confirms the password and issues the session.
create schema eagle_login;
revoke all on schema eagle_login from public, anon, authenticated, service_role, eagle_engine;
grant usage on schema eagle_login to eagle_api;

create table eagle_login.attempts (
  minute_bucket timestamptz not null,
  scope text not null,
  attempts smallint not null,
  primary key (minute_bucket, scope)
);
alter table eagle_login.attempts enable row level security;
revoke all on eagle_login.attempts from public, anon, authenticated, service_role, eagle_engine, eagle_api;

create function eagle_login.username_candidate(handle text, source_ip inet)
returns table (allowed boolean, email text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  minute_start timestamptz := date_trunc('minute', statement_timestamp());
  network_scope text := 'ip:' || coalesce(
    network(set_masklen(source_ip, case when family(source_ip)=6 then 64 else 32 end))::text,
    'unknown'
  );
begin

  -- Update counters under one transaction lock, before any request to Auth.
  perform pg_advisory_xact_lock(678140, 9);
  delete from eagle_login.attempts where minute_bucket < minute_start - interval '1 minute';
  if exists (select from eagle_login.attempts
       where minute_bucket=minute_start
         and ((scope='global' and attempts>=24) or (scope=network_scope and attempts>=6))) then
    return query select false, null::text;
    return;
  end if;

  insert into eagle_login.attempts as hit(minute_bucket, scope, attempts)
    values (minute_start, 'global', 1), (minute_start, network_scope, 1)
    on conflict (minute_bucket, scope) do update set attempts=hit.attempts+1;

  return query select true, (
    select u.email::text
    from eagle_team.profiles p
    join iam.accounts a on a.id=p.id
    join auth.users u on u.id=p.id
    where handle ~ '^[[:alnum:]_.-]{1,40}$' and lower(p.username)=lower(handle) and a.status='active'
      and (a.expires_at is null or a.expires_at>statement_timestamp())
      and u.email_confirmed_at is not null and u.deleted_at is null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
  );
end $$;

revoke all on function eagle_login.username_candidate(text, inet)
  from public, anon, authenticated, service_role, eagle_engine, eagle_api;
grant execute on function eagle_login.username_candidate(text, inet) to eagle_api;
