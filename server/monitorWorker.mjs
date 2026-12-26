import { researchSources } from '../src/monitor/catalog.ts';
import { Pool } from 'pg';
import { checkMinutes } from '../src/monitor/schedule.ts';
import { createProbes, settledTradingDay } from './monitorProbes.mjs';

const groups = {
  history:['stocks','crypto','news','assets'],
  metrics:['fmp','short','sec',...Object.values(researchSources),'close'],
  public:['fed','ecb','aaii','fear','bea','dex','cot','auth','storage'],
};

// SQL is the shared clock, including after a restart. No network request when
// the database cannot grant a lease. No browser path can trigger a check.
export function probeStore(database) {
  return {
    async claim(periods) {
      return (await database.query('select * from eagle_checks.claim($1::jsonb)',[periods])).rows;
    },
    async finish(name,ticket,result) {
      return (await database.query('select eagle_checks.finish($1,$2,$3::jsonb) as accepted',[name,ticket,result])).rows[0].accepted;
    },
  };
}

export async function checkDue({probes,store,sources,budget,now=Date.now,onError=()=>{}}) {
  const periods = checkMinutes(now());
  const requested = Object.fromEntries(sources.filter(id=>probes[id] && periods[id]).map(id=>[id,periods[id]]));
  // Once shortly after the available close changes, even if a daily check ran earlier.
  if (requested.close && settledTradingDay(now())!==settledTradingDay(now()-5*60_000)) requested.close=5;
  const jobs = await store.claim(requested);
  const completed = [];
  async function next() {
    while (jobs.length) {
      const {name,ticket} = jobs.shift();
      if (!requested[name]) continue;
      const start = now();
      try {
        const run = probes[name];
        const sample = groups.history.includes(name) && budget ? await budget(run) : await run();
        if (!sample) continue; // Busy chart service. Defer, never label the provider down.
        const ms = Math.max(0, Math.min(600000,Math.round(now()-start)));
        if (await store.finish(name,ticket,{...sample,ms})) completed.push(name);
      } catch { onError(name); }
    }
  }
  await Promise.all([next(),next()]);
  return completed;
}

export function startMonitorWorker(env,{service,budget,log=console.warn,createPool=config=>new Pool(config)}={}) {
  if (env.EAGLE_MONITOR_WORKER!=='1') return;
  try { return launch(env,service,budget,log,createPool); }
  catch {
    // A monitor configuration error must never take down the history or metrics service.
    log('Monitor disabled: invalid worker configuration');
  }
}

function launch(env,service,budget,log,createPool) {
  const url = new URL(env.EAGLE_MONITOR_DATABASE_URL);
  const ref = env.EAGLE_MONITOR_PROJECT;
  const user = decodeURIComponent(url.username);
  if (!/^[a-z0-9]{20}$/.test(ref) || !['postgresql:','postgres:'].includes(url.protocol) || !url.password ||
      url.pathname!=='/postgres' || url.search || url.hash ||
      !(url.hostname==='db.'+ref+'.supabase.co' && user==='eagle_monitor' ||
        /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && user==='eagle_monitor.'+ref))
    throw new Error('Invalid monitor database target');
  if (env.VITE_EAGLE_SUPABASE_URL && new URL(env.VITE_EAGLE_SUPABASE_URL).hostname!==ref+'.supabase.co')
    throw new Error('Monitor project mismatch');
  const pool = createPool({host:url.hostname, port:Number(url.port||5432), user, password:decodeURIComponent(url.password),
    database:'postgres',ssl:{rejectUnauthorized:true,ca:env.EAGLE_MONITOR_CA?.replaceAll('\\n','\n')},
    max:2,connectionTimeoutMillis:5000,query_timeout:6000,allowExitOnIdle:true});
  pool.on('error',()=>log('Monitor connection unavailable'));
  const sources = [...groups[service],...groups.public];
  const probes = createProbes(env,{database:pool});
  for (const id of sources) if (!probes[id] && (id!=='auth'||service==='metrics')) log('Monitor missing configuration: '+id);
  let stopped=false,timer;
  const tick = async () => {
    try { await checkDue({probes,store:probeStore(pool),sources,budget,onError:id=>log('Monitor check unavailable: '+id)}); }
    catch { log('Monitor scheduler unavailable'); }
    if (!stopped) { timer=setTimeout(tick,60000); timer.unref(); }
  };
  void tick();
  return () => { stopped=true; clearTimeout(timer); return pool.end(); };
}
