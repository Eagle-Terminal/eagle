import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { checkMinutes } from '../src/monitor/schedule.ts';
import { sourceIds, researchSources } from '../src/monitor/catalog.ts';
import { createProbes, settledTradingDay } from './monitorProbes.mjs';
import { checkDue, startMonitorWorker } from './monitorWorker.mjs';
import { createResearchRoute } from './researchRoute.mjs';
import { createHistoryPilot } from './historyPilot.mjs';
import { historyLiveResponse } from './historyRoute.mjs';
import { createReporter } from './monitor.mjs';

const at=Date.parse('2026-12-24T16:30:00Z');
const config={ALPACA_API_KEY_ID:'k',ALPACA_API_SECRET:'s',FMP_API_KEY:'test',
  MASSIVE_API_KEY:'test', SEC_EDGAR_USER_AGENT:'Eagle',VITE_EAGLE_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',
  VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY:'test'};
const day='2026-12-24';

test('every configured source has a probe and a schedule respecting the NYSE holiday and short day',()=>{
  const periods=checkMinutes(at);
  const names=[...sourceIds.filter(id=>id!=='fmpResearch'),...Object.values(researchSources)].sort();
  assert.deepEqual(Object.keys(periods).sort(),names);
  assert.deepEqual(Object.keys(createProbes(config,{database:{}})).sort(),names);
  assert.equal(periods.stocks,5);
  assert.equal(checkMinutes(at+2*3600000).stocks,60);
  assert.equal(checkMinutes(at+86400000).stocks,60);
  assert.equal(checkMinutes(at+86400000).crypto,5);
  assert.equal(settledTradingDay(at+86400000),day);
  assert.equal(settledTradingDay(at),'2026-12-23');
  assert.equal(startMonitorWorker({}),undefined);
});

test('an optional worker starts independently of the browser and stops without disrupting the service',async()=>{
  const warnings=[];
  const opts={service:'history',log:value=>warnings.push(value)};
  const env={EAGLE_MONITOR_WORKER:'1',EAGLE_MONITOR_PROJECT:'abcdefghijklmnopqrst'};
  assert.equal(startMonitorWorker(env,opts),undefined);
  assert.deepEqual(warnings,['Monitor disabled: invalid worker configuration']);
  const calls=[];
  const pool={on(){},async query(sql,params){calls.push([sql,params]);return {rows:[]};},async end(){calls.push('end');}};
  const stop=startMonitorWorker({...env,...config,EAGLE_MONITOR_DATABASE_URL:'postgres://eagle_monitor:example@db.abcdefghijklmnopqrst.supabase.co/postgres'},
    {...opts,createPool:options=>{assert.equal(options.ssl.rejectUnauthorized,true);return pool;}});
  await new Promise(resolve=>setImmediate(resolve));
  await stop();
  assert.match(calls[0][0],/eagle_checks.claim/);
  assert.equal(calls[0][1][0].fear,30);
  assert.equal(calls[0][1][0].sec,undefined);
  assert.equal(calls[1],'end');
});

test('second tick makes no HTTP requests and a busy chart budget never creates false failures',async()=>{
  let sends=0;
  const results=[];
  const probes=createProbes(config,{now:()=>at,fetch:async()=>{
    sends++;
    return Response.json({dates:[day],values:[54.3]});
  }});
  const store={claim:async periods=>Object.keys(periods).filter(name=>!results.includes(name)).map(name=>({name,ticket:1})),
    finish:async(name,ticket,r)=>{assert.equal(r.state,'ok');results.push(name);return true;}};
  const tick=()=>checkDue({probes,store,sources:['stocks','fear','crypto'],budget:async()=>undefined});
  assert.deepEqual(await tick(),['fear']);
  assert.deepEqual(await tick(),[]);
  assert.equal(sends,1);
});

test('an automatic request takes a background slot and yields to existing loads',async t=>{
  const pilot=createHistoryPilot({headers:{},now:()=>at,liveIntervalMs:0});
  t.after(()=>pilot.close());
  let release;
  const first=pilot.monitorSlot(()=>new Promise(resolve=>{release=resolve;}));
  assert.equal(await pilot.monitorSlot(()=>assert.fail()),undefined);
  await new Promise(resolve=>setImmediate(resolve));
  release('done');
  assert.equal(await first,'done');
  const current=pilot.stats().alpaca;
  assert.equal(current.pagesLastMinute,1);
  assert.equal(current.pagesByPriority.background.pages,1);
});

test('one live batch is confirmed once, including when a second chart asks for its cache',async t=>{
  const pilot=createHistoryPilot({headers:{},now:()=>at,liveIntervalMs:0,fetch:async()=>Response.json({
    bars:{'BTC/USD':[{t:'2026-12-24T16:27:00Z',o:10,h:11,l:9,c:10,v:5}]}
  })});
  t.after(()=>pilot.close());
  const params=new URLSearchParams({symbols:'BTC/USD'});
  const first=await historyLiveResponse(pilot,params);
  assert.equal(first.headers['X-Eagle-Live-Proof'],'crypto');
  assert.equal((await historyLiveResponse(pilot,params)).headers['X-Eagle-Live-Proof'],undefined);
});

test('no calls if no credentials or if leases cannot be obtained',async()=>{
  const probes=createProbes({},{fetch:()=>assert.fail()});
  assert.equal(probes.stocks,undefined);
  await assert.rejects(checkDue({probes,sources:['fear'],store:{claim:async()=>{throw Error('offline');}}}));
});

test('probe validates payload, age, errors, 429 backoff and never forwards exception text',async()=>{
  const run=(body,status=200)=>createProbes(config,{now:()=>at,fetch:async()=>Response.json(body,{status,headers:{'Retry-After':'2400'}})});
  assert.equal((await run({}).fear()).state,'error');
  assert.equal((await run({dates:['2026-11-30'],values:[30]}).fear()).state,'stale');
  assert.equal((await run({dates:[day],values:[101]}).fear()).state,'error');
  assert.equal((await run([{symbol:'AAPL',gradingCompany:'Company',action:'upgrade',publishedDate:day+'T15:00:00Z'}]).fmpRatings()).state,'ok');
  assert.deepEqual(await run({},429).crypto(),{http:429,state:'error',retryMinutes:40});
  assert.deepEqual(await run({},403).sec(),{http:403,state:'error'});
  const probes=createProbes(config,{fetch:async()=>{throw Error('apikey=secret');}});
  assert.equal(JSON.stringify(await probes.fmp()).includes('secret'),false);
});

test('recent worker series feeds the panel without an external call or a false upstream hit',async t=>{
  const series=[{date:new Date().toISOString().slice(0,10),score:54.3}];
  let calls=0;
  const route=createResearchRoute(async()=>{calls++;return new Response(null,{status:403});});
  const seen=[];
  const reporter=createReporter(async(_,s)=>seen.push(...s),Date.now,()=>{});
  const server=createServer((req,res)=>{
    req.monitorSentiment=async()=>({at:Date.now(),series});
    reporter.observe(req,res,[]);
    return route(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/research?feed=fear-greed');
  assert.deepEqual((await r.json()).series,series);
  assert.equal(calls,0);
  assert.equal(seen[0].origin,'cache');
});

test('a provider 403 is recorded even though the Eagle replies 200, with no repeat on the next visit',async t=>{
  let calls=0;
  const route=createResearchRoute(async()=>{calls++;return new Response(null,{status:403});});
  const seen=[];
  const reporter=createReporter(async(_,s)=>seen.push(...s),Date.now,()=>{});
  const server=createServer((req,res)=>{
    reporter.observe(req,res,[]);
    return route(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  for(let i=0;i<2;i++){
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/research?feed=fear-greed');
    assert.equal(r.status,200);
    assert.equal((await r.json()).snapshot,true);
  }
  assert.equal(calls,1);
  assert.equal(seen[0].origin,'upstream');
  assert.equal(seen[0].state,'error');
  assert.equal(seen[0].http,403);
  assert.equal(seen[1].origin,'cache');
});

test('FMP research checks the panel endpoints independently and skips the one already observed',async()=>{
  const paths=[];
  const probes=createProbes(config,{now:()=>at,fetch:async url=>{
    paths.push(url.pathname);
    if(url.pathname.endsWith('/earnings-calendar')) return Response.json([{date:day,symbol:'AAPL'}]);
    return Response.json({}, {status:402});
  }});
  const saved={};
  const store={claim:async periods=>Object.keys(periods).filter(k=>!(k in saved)).map(name=>({name,ticket:1})),
    finish:async (name,ticket,r)=>{saved[name]=r;return true}};
  const run=()=>checkDue({probes,store,now:()=>at,sources:Object.values(researchSources)});
  await run();
  assert.equal(saved.fmpEarnings.state,'ok');
  assert.equal(saved.fmpRatings.http,402);
  assert.equal(saved.fmpEconomic.http,402);
  assert.equal(new Set(paths).size,3);
  delete saved.fmpRatings;
  await run();
  assert.equal(paths.length,4);
  assert.equal(paths.at(-1),'/stable/grades-latest-news');
});
