-- No browser endpoint to start probes. Only the worker can take a lease or submit results.
begin;
create schema eagle_checks;
revoke all on schema eagle_checks from public, anon, authenticated, service_role;
create role eagle_monitor nologin noinherit;
grant usage on schema eagle_checks to eagle_monitor, eagle_engine, eagle_api;
create table eagle_checks.latest (
  source text primary key check (source in ('stocks','crypto','news','assets','fmp','short','sec','fmpResearch',
    'close','dex','cot','fear','aaii','bea','fed','ecb','auth','storage')),
  lease bigint, observed bigint, automatic boolean, state text check(state in ('ok','stale','error','partial')),
  http int check(http between 100 and 599), data_at bigint, latency int check(latency between 0 and 600000),
  last_ok bigint, last_fail bigint, failure_code int, retry_at bigint,
  fear_series jsonb, fear_at bigint
);
alter table eagle_checks.latest enable row level security;
revoke all on eagle_checks.latest from public,anon,authenticated,service_role,eagle_api,eagle_monitor;
grant select,insert,update on eagle_checks.latest to eagle_engine;
create policy checks_read on eagle_checks.latest for select to eagle_engine using(true);
create policy checks_add on eagle_checks.latest for insert to eagle_engine with check(true);
create policy checks_edit on eagle_checks.latest for update to eagle_engine using(true) with check(true);

-- Only an identified provider response renews its clock. A later cache hit cannot erase it.
create function eagle_checks.passive() returns trigger language plpgsql
security invoker set search_path='' as $$
begin
  if new.panel='' and new.origin='upstream' and new.state in ('ok','error','partial','stale') then
    insert into eagle_checks.latest as prior(source,observed,automatic,state,http,data_at,latency,last_ok,last_fail,failure_code)
    values(new.source,new.observed,false,new.state,new.http,new.data_at,new.latency,
      case when new.state='ok' then new.observed end,case when new.state='error' then new.observed end,
      case when new.state='error' then new.http end)
    on conflict(source) do update set observed=new.observed, automatic=false,state=new.state,http=new.http,
      data_at=new.data_at,latency=new.latency,last_ok=coalesce(excluded.last_ok,prior.last_ok),
      last_fail=coalesce(excluded.last_fail,prior.last_fail), retry_at=null,
      failure_code=case when new.state='error' then new.http else prior.failure_code end
    where new.observed>=coalesce(prior.observed,0);
  end if;
  return new;
end $$;
create trigger monitor_direct after insert or update on ops.monitor_signals
for each row execute function eagle_checks.passive();

-- One small batch per tick across all replicas, with no locks held during provider I/O.
create function eagle_checks.claim(periods jsonb) returns table(name text,ticket bigint)
language sql security definer set search_path='' set lock_timeout='500ms' as $$
  with t as (select floor(extract(epoch from statement_timestamp())*1000)::bigint as ms)
  insert into eagle_checks.latest as old(source,lease)
    select key,ms from jsonb_each_text(periods),t order by key
    on conflict(source) do update set lease=excluded.lease
    where coalesce(old.lease,0) < excluded.lease-120000
      and coalesce(old.retry_at,0)<=excluded.lease
      and coalesce(old.observed,0)<=excluded.lease-60000::bigint*greatest(5,least(1440,(periods->>old.source)::int))
  returning source,lease
$$;

create function eagle_checks.finish(item text,ticket bigint,result jsonb) returns boolean
language plpgsql security definer set search_path='' set lock_timeout='500ms' as $$
declare stamp bigint:=floor(extract(epoch from statement_timestamp())*1000);
  status text:=result->>'state';
  code int:=(result->>'http')::int;
  series jsonb:=result->'series';
begin
  if ticket < stamp-120000 or ticket>stamp or status is null then return false; end if;
  if series is not null and (item<>'fear' or status<>'ok' or jsonb_array_length(series) not between 1 and 400
      or octet_length(series::text)>40000) then raise invalid_parameter_value; end if;
  update eagle_checks.latest set
    lease=null, observed=stamp,automatic=true,state=status,http=code,latency=(result->>'ms')::int,
    data_at=(result->>'dataAt')::bigint,
    last_ok=case when status='ok' then stamp else last_ok end,
    last_fail=case when status='error' then stamp else last_fail end,
    failure_code=case when status='error' then code else failure_code end,
    retry_at=case when code=429 then stamp+60000*greatest(15,least(1440,(result->>'retryMinutes')::int)) end,
    fear_series=coalesce(series,fear_series),fear_at=case when series is not null then stamp else fear_at end
    where source=item and lease=ticket and coalesce(observed,0)<ticket;
  return found;
end $$;

-- Only the public sentiment series is shared. No secrets or raw provider payloads.
create function eagle_checks.sentiment() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('series',fear_series,'at',fear_at)
  from eagle_checks.latest where source='fear' and fear_at>extract(epoch from statement_timestamp())*1000-86400000
$$;

create or replace function iam.monitor_read() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare account jsonb := iam.access_state()->'account';
begin
  if (account->>'status'='active' and account->>'role' in ('owner','admin')) is not true then
    raise insufficient_privilege;
  end if;
  return (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'source',coalesce(s.source,c.source),'panel',coalesce(s.panel,''),'state',coalesce(s.state,'unknown'),
    'origin',coalesce(s.origin,'unknown'),'observed',coalesce(s.observed,c.observed),'dataAt',s.data_at,
    'http',s.http,'ms',s.latency,'success',s.last_ok,'failure',s.last_fail,'failureCode',s.failure_code,
    'direct',case when c.observed is not null then jsonb_build_object('state',c.state,'observed',c.observed,
      'automatic',c.automatic,'dataAt',c.data_at,'http',c.http,'ms',c.latency,
      'success',c.last_ok,'failure',c.last_fail,'failureCode',c.failure_code) end
  ))),'[]'::jsonb) from ops.monitor_signals s full join eagle_checks.latest c on s.source=c.source and s.panel=''
    where s.source is not null or c.observed is not null);
end $$;

grant create on schema eagle_checks to eagle_engine;
alter function eagle_checks.claim(jsonb) owner to eagle_engine;
alter function eagle_checks.finish(text,bigint,jsonb) owner to eagle_engine;
alter function eagle_checks.sentiment() owner to eagle_engine;
revoke create on schema eagle_checks from eagle_engine;
revoke all on all functions in schema eagle_checks from public,anon,authenticated,service_role,eagle_api,eagle_monitor;
grant execute on function eagle_checks.claim(jsonb),eagle_checks.finish(text,bigint,jsonb) to eagle_monitor;
grant execute on function eagle_checks.sentiment() to eagle_api;
commit;
