import test from 'node:test';
import assert from 'node:assert/strict';
import {createHistoryRoutes,createHistoryProxy} from './historyProxy.mjs';
import {createServer} from 'node:http';
import {createReporter,deliveries} from './monitor.mjs';
import {sourceHeader,commercialSignals,provenance,parseProviders} from './metricHealth.mjs';

test('observes a real HTTP response without leaking prices or blocking on persistence', async t => {
  const saved = [], deferred = [];
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const reporter = createReporter(async (_,batch) => {
    await wait;
    saved.push(...batch);
  }, Date.now, task => deferred.push(task));
  const upstream = {symbol:'AAPL',interval:'1D',bars:[
    {time:1700000000,open:12,low:11,high:15,close:14,volume:400}]};
  const server = createServer((req,res) => {
    req.originalUrl = '/api'+req.url;
    reporter.observe(req,res,['user','session']);
    res.setHeader('X-Eagle-History-Cache','stale');
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(upstream));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url = 'http://127.0.0.1:'+server.address().port+'/chart-history?symbol=AAPL&interval=1D';
  const response = await fetch(url,{signal:AbortSignal.timeout(3000)});
  assert.deepEqual(await response.json(),upstream);
  assert.equal(saved.length,0);
  release();
  await Promise.all(deferred);
  assert.equal(saved.length,1);
  assert.equal(saved[0].state,'stale');
  assert.equal(saved[0].origin,'cache');
  assert.equal(saved[0].http,200);
  assert.doesNotMatch(JSON.stringify(saved),/AAPL|user|close|volume|session/);
});

test('server coalesces identical samples but saves a failure and recovery immediately', async () => {
  const tasks = [], results = [];
  let now = Date.now();
  const reporter = createReporter((_,batch)=>results.push(...batch),()=>now,task=>tasks.push(task));
  const sample = state=>reporter.report([], [{source:'auth',state,origin:'upstream'}],200,1);
  sample('ok'); sample('ok'); sample('error'); sample('ok');
  now += 16_000;
  sample('ok');
  await Promise.all(tasks);
  assert.deepEqual(results.map(r=>r.state),['ok','error','ok','ok']);
  assert.equal(deliveries({events:[{panel:'chart',source:'auth',state:'ok'}]}),null);
});

test('panel timing accepts bounded ages only, including a failure preceding recovery',()=>{
  const event={source:'stocks',panel:'chart',state:'ok',ageMs:1200,failureAgeMs:4000};
  assert.deepEqual(deliveries({events:[event]}),[{...event,origin:'panel'}]);
  for(const invalid of [{ageMs:-1},{ageMs:.5},{ageMs:90001},{ageMs:null},{ageMs:undefined},
    {failureAgeMs:1199},{failureAgeMs:90001},{observed:1},{failure:0},{http:200},{origin:'upstream'}]){
    assert.equal(deliveries({events:[{...event,...invalid}]}),null);
  }
  assert.equal(deliveries({events:[event,event]}),null);
});

test('proof that one market was contacted cannot promote a partially failed live batch',async()=>{
  const now=Date.parse('2026-12-10T17:00:00Z'), through=now/1000-60;
  const session='2026-12-10', entry={session,through,bars:[{time:through-60,open:2,close:2,low:1,high:3,volume:1}]};
  const saved=[], tasks=[];
  const reporter=createReporter((_,batch)=>saved.push(...batch),()=>now,task=>tasks.push(task));
  const res={statusCode:200,end(){},monitorMarkets:['crypto']};
  reporter.observe({method:'GET',url:'/api/chart-live?symbols=BTC%2FUSD,ETH%2FUSD'},res,[]);
  res.end(JSON.stringify({session,symbols:{'BTC/USD':entry,'ETH/USD':entry},failedSymbols:['BTC/USD']}));
  await Promise.all(tasks);
  assert.deepEqual(saved.map(x=>[x.source,x.state,x.origin]),[['crypto','partial','upstream']]);
});

test('metric attribution only follows real providers and the saved fields they supplied', () => {
  const at = 1750000000000;
  const tags = provenance(undefined,['quarter','annual','profile','shortInterest'],new Set(['annual']),at);
  const updated = provenance(tags,['quarter'],new Set(),at+10);
  const snapshot = {quarter:[{}],annual:[{}],shortInterest:[{}],monitorFields:updated};
  assert.equal(sourceHeader(snapshot),'fmp:'+(at+10)+',sec:'+at+',short:'+at);
  assert.equal(sourceHeader({...snapshot,monitorFields:undefined}),'');
  assert.equal(sourceHeader({...snapshot,annual:[]}).includes('sec:'),false);
  const signals = commercialSignals(snapshot,[{dataset:'/stocks/v1/short-interest',status:429}],true,true);
  assert.deepEqual(signals.map(s=>s.state),['ok','partial']);
  assert.equal(parseProviders('[{"source":"auth","state":"ok"}]').length,0);
  assert.equal(parseProviders('bad').length,0);
  assert.deepEqual(parseProviders(JSON.stringify(signals)).map(s=>s.source),['fmp','short']);
});

test('a provider error is visible behind a successful metric response without exposing internal headers', async t => {
  const saved = [], deferred = [];
  const reporter = createReporter((_,batch)=>saved.push(...batch),Date.now,task=>deferred.push(task));
  const tag = 'sec:'+Date.now();
  const route = createHistoryProxy({metrics:true,token:'s'.repeat(48),base:'https://test.example',
    fetch: async () => Response.json({quarter:[{fiscalYear:2025}]},{headers:{
      'X-Eagle-Metric-Sources':tag, 'X-Eagle-Collector':JSON.stringify([
        {source:'fmp',state:'error',code:429,detail:'private text'},
        {source:'sec',state:'ok'}, {source:'auth',state:'ok'},
      ]),
    }})});
  const server = createServer((req,res)=>{
    reporter.observe(req,res,[]);
    void route(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const response = await fetch('http://127.0.0.1:'+server.address().port+'/api/metric-inputs?symbol=AAPL');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-eagle-collector'),null);
  assert.equal(response.headers.get('x-eagle-metric-sources'),tag);
  await response.text();
  await Promise.all(deferred);
  assert.deepEqual(saved.map(({source,state,http})=>[source,state,http]),[['fmp','error',429],['sec','ok',200]]);
  assert.doesNotMatch(JSON.stringify(saved),/private|AAPL/);
});

test('expired catalog and failed close are distinguishable from a generic route outage',async t=>{
  const saved = [], deferred = [];
  const reporter = createReporter((_,batch)=>saved.push(...batch),Date.now,task=>deferred.push(task));
  const server = createServer((req,res)=>{
    reporter.observe(req,res,[]);
    const fallback = req.url.endsWith('names');
    res.setHeader('X-Eagle-Source-Status', fallback ? 'stale' : 'failed');
    res.writeHead(fallback ? 200 : 502).end(fallback ? '{"AAPL":"Apple"}' : '{}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  for (const route of ['asset-names','market-close']) {
    await (await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route)).text();
  }
  await Promise.all(deferred);
  assert.deepEqual(saved.map(({source,state})=>[source,state]),[['assets','stale'],['close','error']]);
});

test('a staging collector only receives metric inputs and its own credential', async t => {
  const original = {...process.env};
  const calls = [];
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of ['EAGLE_ACCESS_ENV', 'EAGLE_STAGING_INPUTS_URL', 'EAGLE_STAGING_INPUTS_TOKEN']) {
      if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key];
    }
  });
  globalThis.fetch = async (target, options) => {
    calls.push([target.hostname, options.headers.Authorization]);
    return Response.json({});
  };
  const config = { metricsBase:'https://existing.example',metricsToken:'a'.repeat(40) };
  const read = async () => {
    const route = createHistoryRoutes(config).get('/api/metric-inputs');
    const res = { setHeader(){}, writeHead(code){ this.code = code; return this; }, end(){} };
    await route({ method:'GET', url:'/api/metric-inputs?symbol=AAPL', headers:{} }, res);
    return res.code;
  };
  process.env.EAGLE_STAGING_INPUTS_URL = 'https://staging.example';
  process.env.EAGLE_STAGING_INPUTS_TOKEN = 'b'.repeat(40);
  process.env.EAGLE_ACCESS_ENV = 'staging';
  assert.equal(await read(),200);
  delete process.env.EAGLE_STAGING_INPUTS_TOKEN;
  assert.equal(await read(),503);
  process.env.EAGLE_ACCESS_ENV = 'production';
  assert.equal(await read(),200);
  assert.deepEqual(calls, [['staging.example','Bearer '+'b'.repeat(40)],['existing.example','Bearer '+'a'.repeat(40)]]);
});
