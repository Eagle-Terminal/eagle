-- Use the database clock and a bounded queue age, never a client timestamp.
-- Preserve the existing grants, RLS, call signatures and one row per link.
begin;

create or replace function iam.monitor_record(events jsonb) returns boolean
language plpgsql security definer set search_path = '' set lock_timeout = '300ms' as $$
declare stamp bigint := floor(extract(epoch from statement_timestamp())*1000);
begin
  if not iam.can_access() then raise insufficient_privilege; end if;
  if jsonb_array_length(events) not between 1 and 96 then raise invalid_parameter_value; end if;
  insert into ops.monitor_signals as old (source,panel,state,origin,observed,data_at,latency,http,last_ok,last_fail,failure_code)
    select e.source,e.panel,e.state,e.origin,t.at,e."dataAt",e.ms,e.http,
      case when e.state='ok' then t.at end,
      case when e.state='error' then t.at
        when e.origin='panel' and e."failureAgeMs" between e."ageMs" and 90000 then stamp-e."failureAgeMs" end,
      case when e.state='error' then e.http end
    from jsonb_to_recordset(events) as e(source text,panel text,state text,origin text,"dataAt" bigint,
      ms int,http int,"ageMs" int,"failureAgeMs" int)
    cross join lateral (select stamp - case when e.origin='panel' then coalesce(e."ageMs",0) else 0 end as at) t
    where e.origin<>'panel' or coalesce(e."ageMs",0) between 0 and 90000
    order by e.source,e.panel
    on conflict (source,panel) do update set
      state=excluded.state,origin=excluded.origin,observed=excluded.observed,
      data_at=excluded.data_at,latency=excluded.latency,http=excluded.http,
      last_ok=greatest(excluded.last_ok,old.last_ok),last_fail=greatest(excluded.last_fail,old.last_fail),
      failure_code=case when excluded.state='error' then excluded.http else old.failure_code end
    where old.observed <= excluded.observed and (old.state<>excluded.state or old.origin<>excluded.origin
      or old.http is distinct from excluded.http or old.observed<=excluded.observed-10000
      or (excluded.origin='panel' and excluded.state<>'error' and excluded.last_fail>coalesce(old.last_fail,0)));
  return true;
end $$;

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
      'automatic',c.automatic,'retryAt',c.retry_at,'dataAt',c.data_at,'http',c.http,'ms',c.latency,
      'success',c.last_ok,'failure',c.last_fail,'failureCode',c.failure_code) end
  ))),'[]'::jsonb) from ops.monitor_signals s full join eagle_checks.latest c on s.source=c.source and s.panel=''
    where s.source is not null or c.observed is not null);
end $$;

commit;
