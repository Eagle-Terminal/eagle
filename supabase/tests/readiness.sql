-- Run as the migration owner after all Eagle migrations, on an empty
-- or populated project. One read-only statement. No calls to Eagle routines.
-- Only fixed check names and aggregate results leave the database.
-- fail = investigate before proceeding. pending = first owner still needed.
-- This does not test credentials, SMTP, redirects, link expiry or live sessions.
with
data_roles(role_name) as (
  values ('anon'::name), ('authenticated'), ('service_role')
),
app_roles as (
  select oid, rolname, rolcanlogin, rolinherit, rolsuper, rolbypassrls,
    rolcreaterole, rolcreatedb, rolreplication, rolconnlimit, rolvaliduntil
  from pg_roles where rolname in ('eagle_api','eagle_engine')
),
-- pg_policy commands in sorted order: a = insert, r = select, w = update.
expected_tables(rel, commands) as (
  values ('iam.accounts','arw'), ('iam.invites','arw'), ('iam.files','r'),
    ('iam.profiles','arw'), ('ops.audit_events','a'), ('ops.sync_heads','arw'),
    ('ops.changes','ar'), ('ops.receipts','ar'), ('ops.monitor_signals','arw')
),
tables as (
  select c.oid, c.relrowsecurity, c.relowner, e.commands,
    (select string_agg(p.polcmd::text,'' order by p.polcmd)
      from pg_policy p where p.polrelid=c.oid) as policies
  from pg_class c left join expected_tables e on c.oid=to_regclass(e.rel)
  where c.relnamespace in ('iam'::regnamespace,'ops'::regnamespace) and c.relkind in ('r','p')
),
expected_functions(signature, kind) as (
  values ('iam.team_recovery(jsonb)','recovery'),
    ('iam.access_state()','api'), ('iam.can_access()','api'), ('iam.command(jsonb)','api'),
    ('iam.monitor_record(jsonb)','api'), ('iam.monitor_read()','api'),
    ('iam.identity()','bridge'), ('iam.identity_at(timestamptz)','bridge'),
    ('iam.actor()','internal'), ('iam.managing()','internal'), ('ops.in_scope(uuid)','internal'),
    ('ops.record_change(uuid,text,uuid,bigint)','internal'),
    ('iam.directory()','bridge'), ('iam.reset_session_cutoff()','private'), ('iam.protect_email_ownership()','private'),
    ('iam.bootstrap_owner(uuid)','private'), ('ops.prune_sync(uuid)','private')
),
functions as (
  select p.oid, p.proowner, p.prosecdef, p.proconfig, p.provolatile, e.kind, e.signature
  from pg_proc p left join expected_functions e on p.oid=to_regprocedure(e.signature)
  where p.pronamespace in ('iam'::regnamespace,'ops'::regnamespace)
),
triggers as (
  select tgname, tgrelid, tgfoid, tgtype, tgdeferrable, tginitdeferred, tgattr
  from pg_trigger where not tgisinternal and tgenabled in ('O','A') and tgqual is null
),
-- Team and Library use public invoker entry points. Their implementations
-- and the IAM bridge must stay outside the PostgREST exposed schemas.
rpc_functions as (
  select p.oid, p.pronamespace='public'::regnamespace as exposed,
         p.proname, p.prosecdef, p.proconfig
  from pg_proc p where p.pronamespace='eagle_rpc'::regnamespace
    or (p.pronamespace='public'::regnamespace and p.proname ~ '^(eagle_team_|library_)')
),
guest_functions as (
  select p.oid, p.pronamespace='public'::regnamespace as exposed, p.prosecdef, p.proconfig
  from pg_proc p where p.pronamespace='eagle_guest'::regnamespace
    or (p.pronamespace='public'::regnamespace and p.proname ~ '^eagle_guest_')
),
community_tables as (
  select c.oid, c.relname, c.relrowsecurity, c.relnamespace='public'::regnamespace as exposed
  from pg_class c where c.relkind in ('r','p') and (
    c.relnamespace in ('eagle_team'::regnamespace,'eagle_private'::regnamespace)
    or (c.relnamespace='public'::regnamespace and c.relname ~ '^library_'))
),
checks(check_name, ok) as (
  values
  ('username_signin.server_only', exists (
    select from pg_proc p join pg_class c on c.oid=to_regclass('eagle_login.attempts')
    where p.oid=to_regprocedure('eagle_login.username_candidate(text,inet)')
      and p.prosecdef and p.provolatile='v' and p.proowner=c.relowner and c.relrowsecurity
      and p.proconfig @> array['search_path=""']
      and has_schema_privilege('eagle_api',p.pronamespace,'usage')
      and not has_schema_privilege('eagle_api',p.pronamespace,'create')
      and has_function_privilege('eagle_api',p.oid,'execute')
      and not exists (select from (select role_name from data_roles union all select 'eagle_engine') r
        where has_schema_privilege(r.role_name,p.pronamespace,'usage,create')
           or has_function_privilege(r.role_name,p.oid,'execute'))
      and not exists (select from (select role_name from data_roles union all select 'eagle_api' union all select 'eagle_engine') r
        where has_any_column_privilege(r.role_name,c.oid,'select,insert,update,references')
           or has_table_privilege(r.role_name,c.oid,'delete,truncate,trigger')))),
  ('persistence.private_data', exists (
    select from pg_class c where c.oid=to_regclass('persistence.documents')
      and c.relrowsecurity and c.relowner<>'eagle_engine'::regrole
      and (select string_agg(polcmd::text,'' order by polcmd) from pg_policy
           where polrelid=c.oid and polroles=array['eagle_engine'::regrole::oid])='arw'
      and not exists (select from (select role_name from data_roles union all select 'eagle_api') r
        where has_any_column_privilege(r.role_name,c.oid,'select,insert,update,references')
           or has_table_privilege(r.role_name,c.oid,'delete,truncate,trigger')))),
  ('persistence.server_only', exists (
    select from pg_proc p where p.oid=to_regprocedure('persistence.sync(jsonb)')
      and p.prosecdef and p.provolatile='v' and p.proowner='eagle_engine'::regrole
      and p.proconfig @> array['search_path=""']
      and has_schema_privilege('eagle_api',p.pronamespace,'usage')
      and has_function_privilege('eagle_api',p.oid,'execute')
      and not has_schema_privilege('eagle_api',p.pronamespace,'create')
      and not has_schema_privilege('eagle_engine',p.pronamespace,'create')
      and not exists (select from data_roles where has_schema_privilege(role_name,p.pronamespace,'usage,create')
        or has_function_privilege(role_name,p.oid,'execute')))),
  ('workspace.private_data', exists (
    select from pg_class c where c.oid=to_regclass('persistence.workspace_resources')
      and c.relrowsecurity and c.relowner<>'eagle_engine'::regrole
      and (select string_agg(polcmd::text,'' order by polcmd) from pg_policy
           where polrelid=c.oid and polroles=array['eagle_engine'::regrole::oid])='arw'
      and not exists (select from (select role_name from data_roles union all select 'eagle_api') r
        where has_any_column_privilege(r.role_name,c.oid,'select,insert,update,references')
           or has_table_privilege(r.role_name,c.oid,'delete,truncate,trigger')))),
  ('workspace.server_only', exists (
    select from pg_proc p where p.oid=to_regprocedure('persistence.workspace(jsonb)')
      and p.prosecdef and p.provolatile='v' and p.proowner='eagle_engine'::regrole
      and p.proconfig @> array['search_path=""']
      and has_schema_privilege('eagle_api',p.pronamespace,'usage')
      and has_function_privilege('eagle_api',p.oid,'execute')
      and not has_schema_privilege('eagle_api',p.pronamespace,'create')
      and not has_schema_privilege('eagle_engine',p.pronamespace,'create')
      and not exists (select from data_roles where has_schema_privilege(role_name,p.pronamespace,'usage,create')
        or has_function_privilege(role_name,p.oid,'execute')))),
  ('journal.private_data', exists (
    select from pg_class c where c.oid=to_regclass('persistence.journal_resources')
      and c.relrowsecurity and c.relowner<>'eagle_engine'::regrole
      and (select string_agg(polcmd::text,'' order by polcmd) from pg_policy
           where polrelid=c.oid and polroles=array['eagle_engine'::regrole::oid])='arw'
      and not exists (select from (select role_name from data_roles union all select 'eagle_api') r
        where has_any_column_privilege(r.role_name,c.oid,'select,insert,update,references')
           or has_table_privilege(r.role_name,c.oid,'delete,truncate,trigger')))),
  ('journal.server_only', exists (
    select from pg_proc p where p.oid=to_regprocedure('persistence.journal(jsonb)')
      and p.prosecdef and p.provolatile='v' and p.proowner='eagle_engine'::regrole
      and p.proconfig @> array['search_path=""']
      and has_schema_privilege('eagle_api',p.pronamespace,'usage')
      and has_function_privilege('eagle_api',p.oid,'execute')
      and not has_schema_privilege('eagle_api',p.pronamespace,'create')
      and not has_schema_privilege('eagle_engine',p.pronamespace,'create')
      and not exists (select from data_roles where has_schema_privilege(role_name,p.pronamespace,'usage,create')
        or has_function_privilege(role_name,p.oid,'execute')))),
  ('builder.private_data', exists (
    select from pg_class c where c.oid=to_regclass('persistence.builder_resources')
      and c.relrowsecurity and c.relowner<>'eagle_engine'::regrole
      and (select string_agg(polcmd::text,'' order by polcmd) from pg_policy
           where polrelid=c.oid and polroles=array['eagle_engine'::regrole::oid])='arw'
      and not exists (select from (select role_name from data_roles union all select 'eagle_api') r
        where has_any_column_privilege(r.role_name,c.oid,'select,insert,update,references')
           or has_table_privilege(r.role_name,c.oid,'delete,truncate,trigger')))),
  ('builder.server_only', exists (
    select from pg_proc p where p.oid=to_regprocedure('persistence.builder(jsonb)')
      and p.prosecdef and p.provolatile='v' and p.proowner='eagle_engine'::regrole
      and p.proconfig @> array['search_path=""']
      and has_schema_privilege('eagle_api',p.pronamespace,'usage')
      and has_function_privilege('eagle_api',p.oid,'execute')
      and not has_schema_privilege('eagle_api',p.pronamespace,'create')
      and not has_schema_privilege('eagle_engine',p.pronamespace,'create')
      and not exists (select from data_roles where has_schema_privilege(role_name,p.pronamespace,'usage,create')
        or has_function_privilege(role_name,p.oid,'execute')))),
  ('builder.install_mirror', exists (
    select from pg_trigger where tgname='sync_builder_install' and tgenabled in ('O','A')
      and tgrelid=to_regclass('persistence.builder_resources')
      and tgfoid=to_regprocedure('eagle_private.sync_builder_install()') and tgtype=21)
    and not exists (select from data_roles where
      has_function_privilege(role_name,'eagle_private.sync_builder_install()','execute'))),
  ('community.latest', exists (
    select from pg_class c where c.oid=to_regclass('public.library_latest')
      and c.relkind='v' and c.reloptions @> array['security_invoker=true']
      and has_table_privilege('authenticated',c.oid,'select')
      and not exists (select from data_roles r where r.role_name<>'authenticated'
        and has_any_column_privilege(r.role_name,c.oid,'select')))),
  ('community.private_schemas', not exists (select from data_roles where
    has_schema_privilege(role_name,'eagle_team','usage,create')
    or has_schema_privilege(role_name,'eagle_private','usage,create')
    or has_schema_privilege(role_name,'eagle_rpc','create')
    or has_schema_privilege(role_name,'eagle_rpc','usage') <> (role_name='authenticated')
    or has_schema_privilege(role_name,'eagle_guest','create')
    or has_schema_privilege(role_name,'eagle_guest','usage') <> (role_name='anon'))),
  ('community.rpc', (select count(*)=25 and count(*) filter (where exposed)=12
    and count(*) filter (where not exposed and proname='member_id')=1
    and bool_and(prosecdef<>exposed and coalesce(proconfig @> array['search_path=""'],false)
      and has_function_privilege('authenticated',oid,'execute')
      and not has_function_privilege('anon',oid,'execute')
      and not has_function_privilege('service_role',oid,'execute')
      and not has_function_privilege('eagle_api',oid,'execute')) from rpc_functions)),
  ('community.guest_rpc', (select count(*)=2 and count(*) filter (where exposed)=1
    and bool_and(prosecdef<>exposed and coalesce(proconfig @> array['search_path=""'],false)
      and has_function_privilege('anon',oid,'execute')
      and not has_function_privilege('authenticated',oid,'execute')
      and not has_function_privilege('service_role',oid,'execute')
      and not has_function_privilege('eagle_api',oid,'execute')) from guest_functions)),
  ('community.private_data', (select count(*)=16 and count(*) filter (where exposed)=7
      and bool_and(relrowsecurity) from community_tables)
    and not exists (select from community_tables t cross join data_roles r
      where (not t.exposed or r.role_name<>'authenticated')
      and (has_any_column_privilege(r.role_name,t.oid,'select,insert,update,references')
        or has_table_privilege(r.role_name,t.oid,'delete,truncate,trigger')))),
  ('community.catalogue', (select bool_and(has_table_privilege('authenticated',t.oid,'select')
    and not has_table_privilege('authenticated',t.oid,'truncate,trigger')
    and not has_any_column_privilege('authenticated',t.oid,'update')
    and has_any_column_privilege('authenticated',t.oid,'insert')=
      (relname in ('library_favorites','library_comments','library_follows'))
    and has_table_privilege('authenticated',t.oid,'delete')=
      (relname in ('library_favorites','library_comments','library_follows'))
    and exists (select from pg_policy p where p.polrelid=t.oid and not p.polpermissive
      and p.polname='require_active_member' and p.polcmd='*' and p.polroles=array['authenticated'::regrole::oid]
      and pg_get_expr(p.polqual,p.polrelid) like '%eagle_rpc.member_id()%'
      and pg_get_expr(p.polwithcheck,p.polrelid) like '%eagle_rpc.member_id()%'))
    from community_tables t where t.exposed)),
  ('roles.restricted', (select count(*)=2 and bool_and(
    rolcanlogin=(rolname='eagle_api') and not (rolinherit or rolsuper or rolbypassrls
      or rolcreaterole or rolcreatedb or rolreplication)
    and not exists (select from pg_auth_members m where m.member=r.oid)
    and (not rolcanlogin or (rolconnlimit<>0 and (rolvaliduntil is null or rolvaliduntil>statement_timestamp())
      and has_database_privilege(r.oid,current_database(),'connect')))) from app_roles r)),
  ('schemas.restricted',
    has_schema_privilege('eagle_api','iam','usage') and not has_schema_privilege('eagle_api','iam','create')
    and not has_schema_privilege('eagle_api','ops','usage,create')
    and has_schema_privilege('eagle_engine','iam','usage') and has_schema_privilege('eagle_engine','ops','usage')
    and not has_schema_privilege('eagle_engine','iam','create') and not has_schema_privilege('eagle_engine','ops','create')),
  ('data_api.isolated', not exists (select from data_roles where
    has_schema_privilege(role_name,'iam','usage,create') or has_schema_privilege(role_name,'ops','usage,create')
    or pg_has_role(role_name,'eagle_api','member') or pg_has_role(role_name,'eagle_engine','member')
    or exists (select from functions f where has_function_privilege(role_name,f.oid,'execute')))),
  ('tables.no_direct_access', not exists (
    select from tables t cross join (select role_name from data_roles union all select 'eagle_api') r
    where has_any_column_privilege(r.role_name,t.oid,'select,insert,update,references')
      or has_table_privilege(r.role_name,t.oid,'delete,truncate,trigger'))),
  ('auth.no_direct_access', not exists (
    select from app_roles r cross join (values ('auth.users'),('auth.sessions')) a(rel)
    where has_any_column_privilege(r.oid,a.rel,'select,insert,update,references')
      or has_table_privilege(r.oid,a.rel,'delete,truncate,trigger'))),
  ('tables.rls', (select count(*)=(select count(*) from expected_tables)
    and bool_and(commands is not null and relrowsecurity and relowner<>'eagle_engine'::regrole
      and policies is not distinct from commands) from tables)
    and not exists (select from pg_policy p join tables t on p.polrelid=t.oid
      where p.polroles<>array['eagle_engine'::regrole::oid] or not p.polpermissive
        or (p.polcmd in ('r','w') and p.polqual is null)
        or (p.polcmd in ('a','w') and p.polwithcheck is null))),
  ('tables.engine_grants', (select bool_and(
    case when strpos(commands,cmd)>0 then has_table_privilege('eagle_engine',oid,priv)
      else not has_any_column_privilege('eagle_engine',oid,priv) end
    and not has_table_privilege('eagle_engine',oid,'delete,truncate,trigger'))
    from tables cross join (values ('r','select'),('a','insert'),('w','update'),('x','references')) g(cmd,priv))),
  ('functions.definers', (select count(*)=(select count(*) from expected_functions)
    and bool_and(kind is not null and coalesce(proconfig @> array['search_path=""'],false)
      and prosecdef=(kind in ('api','bridge','recovery'))
      and proowner=case when kind='api' then 'eagle_engine'::regrole::oid
        else (select relowner from tables where oid='iam.accounts'::regclass) end) from functions)),
  ('functions.execute', (select bool_and(
    has_function_privilege('eagle_api',oid,'execute')=(kind in ('api','recovery'))
    and has_function_privilege('eagle_engine',oid,'execute')=(kind in ('api','bridge','internal'))) from functions)),
  ('team.continuity',
    exists (select from functions where signature='iam.team_recovery(jsonb)' and provolatile='v')
    and exists (select from pg_attribute where attrelid='eagle_team.journal_shares'::regclass
      and attname='disabled' and attnotnull and not attisdropped)
    and exists (select from triggers where tgname='retire_journal_on_account_change' and tgtype=17
      and tgrelid='iam.accounts'::regclass and tgfoid=to_regprocedure('eagle_team.retire_journal_links()'))
    and exists (select from triggers where tgname='retire_journal_on_manager_change' and tgtype=25
      and tgrelid='eagle_team.members'::regclass and tgfoid=to_regprocedure('eagle_team.retire_journal_links()'))
    and not exists (select from data_roles where has_function_privilege(role_name,'eagle_team.retire_journal_links()','execute'))),
  ('migration.revalidation',
    exists (select from functions where signature='iam.command(jsonb)' and provolatile='v')
    and exists (select from functions where signature='iam.identity_at(timestamptz)')
    and to_regprocedure('auth.uid()') is not null
    and (select count(*)=4 from pg_attribute where attrelid='auth.sessions'::regclass
      and attname in ('id','user_id','created_at','not_after'))
    and exists (select from pg_attribute where attrelid='iam.accounts'::regclass and attname='session_valid_after')
    and (select count(*)=3 from pg_attribute where attrelid='ops.audit_events'::regclass
      and attname in ('invite_id','role_before','role_after'))
    and exists (select from pg_attrdef d join pg_attribute a on a.attrelid=d.adrelid and a.attnum=d.adnum
      where adrelid='iam.invites'::regclass and attname='created_at' and pg_get_expr(adbin,adrelid)='clock_timestamp()')),
  -- tgtype bit mask: row 1, before 2, insert 4, update 16.
  ('registration.open', not exists (select from pg_trigger t join pg_proc p on p.oid=t.tgfoid
    where t.tgrelid='auth.users'::regclass and not t.tgisinternal and p.pronamespace='iam'::regnamespace
      and t.tgname<>'eagle_email_ownership')
    and exists (select from functions where signature='iam.directory()'
      and pg_get_functiondef(oid) like '%iam.managing()%')
    and exists (select from functions where signature='iam.identity_at(timestamptz)'
      and pg_get_functiondef(oid) like '%email_confirmed_at is not null%'
      and pg_get_functiondef(oid) like '%s.created_at>=u.email_confirmed_at%'
      and pg_get_functiondef(oid) not like '%invited_at is not null%')),
  ('triggers.email_ownership', exists (select from triggers where tgrelid='auth.users'::regclass
    and tgname='eagle_email_ownership' and tgfoid=to_regprocedure('iam.protect_email_ownership()') and tgtype=19)),
  ('triggers.reinstatement', exists (select from triggers where tgrelid='iam.accounts'::regclass
    and tgname='require_new_session' and tgfoid=to_regprocedure('iam.reset_session_cutoff()') and tgtype=19
    and (select attnum from pg_attribute where attrelid=tgrelid and attname='status')=any(tgattr))),
  ('accounts.linked', not exists (select from iam.accounts a where
    not exists (select from iam.profiles p where p.owner_id=a.id)
    or not exists (select from ops.sync_heads h where h.owner_id=a.id)
    or not exists (select from auth.users u where u.id=a.id and u.email_confirmed_at is not null)))
)
select check_name, case when ok then 'ok' else 'fail' end as result from checks
union all
select 'bootstrap.owner', case
  when exists (select from iam.accounts a join auth.users u on u.id=a.id
    where a.role='owner' and a.status='active' and a.expires_at is null and u.deleted_at is null
      and not u.is_anonymous and u.email is not null and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())) then 'ok'
  when not exists (select from iam.accounts) then 'pending'
  when not exists (select from iam.accounts where role='owner')
    and exists (select from iam.accounts a join auth.users u on u.id=a.id
      where a.status='pending' and u.email is not null and u.email_confirmed_at is not null and u.deleted_at is null
        and not u.is_anonymous and (u.banned_until is null or u.banned_until<=statement_timestamp())) then 'pending'
  else 'fail' end
order by check_name;
