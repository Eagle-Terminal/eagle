-- Fixed cardinality: one last observation per trusted source or browser link.
-- Only the server login can call these functions. No direct PostgREST access.
begin;
create table ops.monitor_signals (
  source text not null check (source ~ '^[A-Za-z]{1,24}$'),
  panel text not null check (panel ~ '^[a-z0-9-]{0,40}$'),
  state text not null check (state in ('ok','unknown','partial','stale','error')),
  origin text not null check (origin in ('upstream','unknown','cache','panel')),
  observed bigint not null, data_at bigint, latency integer, http integer,
  last_ok bigint, last_fail bigint, failure_code integer,
  primary key(source,panel),
  check ((panel='') = (origin<>'panel'))
);
alter table ops.monitor_signals enable row level security;
revoke all on ops.monitor_signals from public, anon, authenticated, service_role, eagle_api;
grant select,insert,update on ops.monitor_signals to eagle_engine;
create policy monitor_read on ops.monitor_signals for select to eagle_engine using (true);
create policy monitor_insert on ops.monitor_signals for insert to eagle_engine with check (true);
create policy monitor_update on ops.monitor_signals for update to eagle_engine using (true) with check (true);

create function iam.monitor_record(events jsonb) returns boolean
language plpgsql security definer set search_path = '' set lock_timeout = '300ms' as $$
declare stamp bigint := floor(extract(epoch from statement_timestamp())*1000);
begin
  if not iam.can_access() then raise insufficient_privilege; end if;
  if jsonb_array_length(events) not between 1 and 96 then raise invalid_parameter_value; end if;
  insert into ops.monitor_signals as old (source,panel,state,origin,observed,data_at,latency,http,last_ok,last_fail,failure_code)
    select e.source,e.panel,e.state,e.origin,stamp,e."dataAt",e.ms,e.http,
      case when e.state='ok' then stamp end, case when e.state='error' then stamp end,
      case when e.state='error' then e.http end
    from jsonb_to_recordset(events) as e(source text,panel text,state text,origin text,"dataAt" bigint,ms int,http int)
    order by e.source,e.panel
    on conflict (source,panel) do update set
      state=excluded.state,origin=excluded.origin,observed=stamp,data_at=excluded.data_at,latency=excluded.latency,http=excluded.http,
      last_ok=coalesce(excluded.last_ok,old.last_ok),last_fail=coalesce(excluded.last_fail,old.last_fail),
      failure_code=case when excluded.state='error' then excluded.http else old.failure_code end
    where old.observed <= stamp and (old.state<>excluded.state or old.origin<>excluded.origin
      or old.http is distinct from excluded.http or old.observed<=stamp-10000);
  return true;
end $$;

create function iam.monitor_read() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare account jsonb := iam.access_state()->'account';
begin
  if (account->>'status'='active' and account->>'role' in ('owner','admin')) is not true then
    raise insufficient_privilege;
  end if;
  return (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'source',source,'panel',panel,'state',state,'origin',origin,'observed',observed,'dataAt',data_at,
    'http',http,'ms',latency,'success',last_ok,'failure',last_fail,'failureCode',failure_code
  ))),'[]'::jsonb) from ops.monitor_signals);
end $$;
grant create on schema iam to eagle_engine;
alter function iam.monitor_record(jsonb) owner to eagle_engine;
alter function iam.monitor_read() owner to eagle_engine;
revoke create on schema iam from eagle_engine;
revoke all on function iam.monitor_record(jsonb),iam.monitor_read() from public,anon,authenticated,service_role;
grant execute on function iam.monitor_record(jsonb),iam.monitor_read() to eagle_api;
commit;
