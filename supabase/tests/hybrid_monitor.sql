-- Run in an isolated staging database after the hybrid migration.
-- Rollback leaves the actual provider observations in place.
begin;
do $$
declare
  task bigint;
  item record;
  untrusted name;
begin
  foreach untrusted in array array['anon','authenticated','service_role','eagle_api'] loop
    if has_function_privilege(untrusted,'eagle_checks.claim(jsonb)','execute')
       or has_function_privilege(untrusted,'eagle_checks.finish(text,bigint,jsonb)','execute')
       or has_table_privilege(untrusted,'eagle_checks.latest','select,insert,update,delete')
    then raise exception 'Unexpected probe access'; end if;
  end loop;
  if has_function_privilege('eagle_monitor','iam.monitor_read()','execute')
      or has_table_privilege('eagle_monitor','ops.monitor_signals','select,update')
      or not has_function_privilege('eagle_monitor','eagle_checks.claim(jsonb)','execute')
      or not has_function_privilege('eagle_monitor','eagle_checks.finish(text,bigint,jsonb)','execute')
      or not has_function_privilege('eagle_api','eagle_checks.sentiment()','execute')
  then raise exception 'Wrong service grants'; end if;

  update eagle_checks.latest set observed=0,lease=null,retry_at=null where source in ('fmpEarnings','fmpEconomic','fmpRatings');
  for item in select * from eagle_checks.claim('{"fmpEarnings":60,"fmpEconomic":60,"fmpRatings":60}') loop
    if not eagle_checks.finish(item.name,item.ticket,
      case when item.name='fmpEarnings' then '{"state":"ok","http":200}'::jsonb else '{"state":"error","http":402}'::jsonb end)
      then raise exception 'Missing research result'; end if;
  end loop;
  if (select count(*) from eagle_checks.latest where (source='fmpEarnings' and state='ok')
      or (source in ('fmpEconomic','fmpRatings') and http=402))<>3 then raise exception 'Research feeds overwrote each other'; end if;

  update eagle_checks.latest set observed=0,lease=null,retry_at=null where source='fear';
  select ticket into strict task from eagle_checks.claim('{"fear":30}');
  if exists(select from eagle_checks.claim('{"fear":30}')) then raise exception 'Lease was not exclusive'; end if;
  if eagle_checks.finish('fear',task-1,'{"state":"error"}') then raise exception 'Wrong lease accepted'; end if;
  if not eagle_checks.finish('fear',task,'{"state":"error","http":403}') then raise exception 'Valid result rejected'; end if;
  if exists(select from eagle_checks.claim('{"fear":30}')) then raise exception 'Immediate retry'; end if;
  insert into ops.monitor_signals(source,panel,observed,http,state,origin)
    values ('fear','',task,200,'ok','cache')
    on conflict(source,panel) do update set observed=task,http=200,state='ok',origin='cache';
  select * into strict item from eagle_checks.latest where source='fear';
  if item.http<>403 or not item.automatic then raise exception 'Cache replaced upstream error'; end if;
  update eagle_checks.latest set observed=0 where source='fear';
  select ticket into strict task from eagle_checks.claim('{"fear":30}');
  update ops.monitor_signals set origin='upstream',observed=task+1 where source='fear' and panel='';
  if eagle_checks.finish('fear',task,'{"state":"error","http":403}') then raise exception 'Late probe won'; end if;
  select * into strict item from eagle_checks.latest where source='fear';
  if item.state<>'ok' or item.automatic or item.http<>200 then raise exception 'Missing passive success'; end if;
end $$;
select 'ok' as hybrid_checks;
rollback;
