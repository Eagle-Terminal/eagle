-- Keep legacy rows readable during rollout. Only new observations count for the three feeds.
begin;
alter table eagle_checks.latest drop constraint latest_source_check;
alter table eagle_checks.latest add constraint latest_source_check check (source in ('stocks','crypto','news','assets','fmp','short','sec','fmpResearch','fmpEarnings','fmpEconomic','fmpRatings',
    'close','dex','cot','fear','aaii','bea','fed','ecb','auth','storage'));
commit;
