import {act} from 'react';
import {cleanup, render, click} from '../../test/render.mjs';
import assert from 'node:assert/strict';
import {test,afterEach} from 'node:test';
import {AccessActor} from '../access/actor.ts';
import {Monitor} from './Monitor.tsx';
import {ApiMonitor} from './ApiMonitor.tsx';
import {sourceIds, type Delivery, type Sample} from './catalog.ts';
import {createQueue, delivered, observeDeliveries, storageState} from './delivery.ts';
import {stateOf, liveRows, splitLinks} from './status.ts';

afterEach(cleanup);

test('access and editing conflicts do not mark a storage integration as down', () => {
  for (const status of [401, 403, 409]) assert.equal(storageState(status, false), undefined);
  assert.equal(storageState(503, false), 'error');
  assert.equal(storageState(200, false), 'partial');
  assert.equal(storageState(200, true), 'ok');
});

const now = Date.now();

test('the latest confirmed source survives cache hits without manufacturing a panel delivery',()=>{
  const direct = {automatic:true,observed:now-60000,state:'ok' as const,http:200};
  const source:Sample={source:'fear',panel:'',origin:'cache',observed:now,state:'stale',direct};
  const monitor=(rows:Sample[],at=now)=>liveRows(rows,at).find(r=>r.id==='fear')!;
  const row=monitor([source]);
  assert.equal(row.item.state,'ok');
  assert.match(row.item.evidence,/automática/);
  assert.equal(row.links[0].state,'unknown');
  const error=monitor([{...source,direct:{...direct,automatic:false,state:'error',http:403}},
    {source:'fear',panel:'fear-greed',observed:now,state:'ok'}]);
  assert.equal(error.item.state,'error');
  assert.match(error.item.evidence,/403/);
  assert.equal(error.links[0].state,'ok');
  assert.equal(monitor([source],now+34*60000).item.state,'stale');
});
const samples:Sample[] = [
  {source:'stocks',panel:'',observed:now,state:'ok',origin:'upstream'},
  {source:'stocks',panel:'chart',observed:now,state:'ok'},
  {source:'stocks',panel:'seasonality',observed:now,state:'error'},
  {source:'short',panel:'',observed:now,state:'error'},
];

test('the first row is a failed source, while hidden panel failures stay visible on a working feed', async () => {
  let reloads = 0;
  const {container} = await render(<ApiMonitor now={now} samples={samples} failed={false}
    refreshing={false} reload={()=>reloads++}/>);
  const rows = container.querySelectorAll('.lineButton');
  assert.equal(rows.length,sourceIds.length);
  assert.equal(rows[0].getAttribute('aria-controls'),'detail-short');
  const line = container.querySelector('[aria-controls="detail-stocks"]')!;
  const summary = line.closest('.apiSummary')!;
  assert.ok(summary.querySelector('.sourceHealth.health-ok'));
  assert.ok(summary.querySelector('.hiddenTag .health-error'));
  const stockLinks = liveRows(samples,now).find(row => row.id === 'stocks')!.links;
  const compact = splitLinks(stockLinks, false, '', 2);
  assert.equal(compact.visible.length, 2);
  assert.equal(compact.hidden.length, stockLinks.length - 2);
  assert.ok(compact.hidden.some(link => link.state === 'error'));
  await click(line);
  assert.equal(line.getAttribute('aria-expanded'),'true');
  assert.equal(summary.querySelector('.hiddenTag'),null);
  assert.match(summary.textContent!,/Seasonality/);
  await click(rows[0]);
  assert.equal(line.getAttribute('aria-expanded'), 'false');
  assert.equal(container.querySelectorAll('.isOpen').length,1);
  await click(container.querySelector('.allRows'));
  assert.equal(container.querySelectorAll('.isOpen').length,sourceIds.length);
  await click(container.querySelector('.allRows'));
  assert.equal(container.querySelectorAll('.isOpen').length,0);
  await click(container.querySelector('.statusFilters .health-error')!.parentElement);
  assert.equal(container.querySelectorAll('.lineButton').length,1);
  await click(container.querySelector('.renew'));
  assert.equal(reloads,1);
});

test('silence, cache and API failures cannot produce a green provider by default', () => {
  assert.equal(stateOf(undefined,now),'unknown');
  assert.equal(stateOf(samples[0],now+11*60_000),'unknown');
  assert.equal(stateOf({...samples[0],origin:'cache'},now),'partial');
  assert.equal(stateOf(samples[3],now),'error');
  const row = liveRows(samples,now).find(r=>r.id==='stocks')!;
  assert.ok(splitLinks(row.links,false,'season').visible[0].name.includes('Season'));
});

test('an unverified success cannot replace an expired direct check or clear an active backoff',()=>{
  const observed=now-9*60000;
  const direct={automatic:true,observed,http:429,state:'error' as const};
  const read=(partial:Partial<Sample>)=>liveRows([{source:'crypto',panel:'',observed:now,state:'ok',origin:'unknown',...partial}],now)
    .find(r=>r.id==='crypto')!.item;
  assert.equal(read({}).state,'unknown');
  assert.equal(read({direct}).state,'unknown');
  assert.equal(read({direct,origin:'cache'}).state,'partial');
  assert.equal(read({direct,origin:'upstream',observed:observed-1000}).state,'unknown');
  const waiting=read({direct:{...direct,retryAt:now+360000}});
  assert.equal(waiting.state,'error');
  assert.match(waiting.evidence,/429.*Nova tentativa/);
  assert.equal(read({direct:{...direct,retryAt:now-1}}).state,'unknown');
  assert.equal(read({direct:{...direct,state:'ok',http:200,observed:now-1000},origin:'cache',state:'stale'}).routeNote,'Cache · Atrasada');
  const healthy={...direct,state:'ok' as const,http:200,observed:now-1000};
  assert.equal(read({direct:healthy,state:'stale'}).state,'partial');
  assert.equal(read({direct:healthy,state:'partial'}).state,'partial');
  assert.equal(read({direct:healthy,state:'stale',observed:now-2000}).state,'ok');
  assert.equal(read({direct:healthy,state:'ok',origin:'cache'}).state,'ok');
});

test('a stock probe cannot turn green again across the close or after the probe expires',()=>{
  const at=(time:string)=>Date.parse('2026-12-28T'+time+':00Z');
  const read=(observed:number,time:string)=>liveRows([{source:'stocks',panel:'',observed,state:'ok',origin:'upstream',
    direct:{automatic:true,observed,state:'ok'}}],at(time))[0].item.state;
  assert.equal(read(at('20:40'),'20:59'),'unknown');
  assert.equal(read(at('20:40'),'21:01'),'unknown');
  assert.equal(read(at('21:02'),'21:58'),'ok');
  assert.equal(read(at('14:10'),'14:31'),'unknown');
});

test('queue is limited to declared pairs and retains a recovery and the preceding error', async () => {
  const batches:Delivery[][] = [];
  const timing:unknown[]=[];
  let at=1000;
  const queue = createQueue(async (batch,times)=>{
    batches.push(batch);
    timing.push(...times);
    return true;
  },()=>at);
  queue.record('stocks','chart','error');
  at+=200;
  queue.record('stocks','chart','ok');
  queue.record('auth','chart','ok');
  queue.record('stocks','chart');
  await queue.flush();
  assert.deepEqual(batches,[[{source:'stocks',panel:'chart',state:'ok'}]]);
  assert.deepEqual(timing,[{ageMs:0,failureAgeMs:200}]);
  queue.record('stocks','chart','ok');
  queue.close();
  await queue.flush();
  assert.equal(batches.length,1);
});

test('daily signals outlive the 15 minute refresh without extending live chart or provider signals',()=>{
  for (const source of ['stocks','crypto'] as const) {
    const read=(panel:string,minutes:number)=>stateOf({panel,source,observed:now,state:'ok',origin:panel?'panel':'upstream'},now+minutes*60000);
    for (const panel of ['watchlist','screener','builder','heat-map','custom-index']) {
      assert.equal(read(panel,17),'ok');
      assert.equal(read(panel,19),'unknown');
    }
    for (const panel of ['chart','strategy-results','seasonality','']) assert.equal(read(panel,11),'unknown');
  }
});

test('one bounded retry keeps the original age, drops expired samples and stops on a permanent refusal',async()=>{
  for (const mode of ['failure','timeout','discard','expired','close']) {
    let at=0;
    const ages:number[]=[];
    const queue=createQueue(async (_,timing)=>{
      ages.push(timing[0].ageMs);
      if (mode==='timeout') throw Error('timeout');
      return mode==='discard' ? 'discard' : false;
    },()=>at);
    queue.record('stocks','chart','ok');
    at=30000;
    await queue.flush();
    if (mode==='close') queue.close();
    at=mode==='expired' ? 91000 : 60000;
    await queue.flush();
    await queue.flush();
    assert.deepEqual(ages,['failure','timeout'].includes(mode)?[30000,60000]:[30000],mode);
  }
});

test('a late failed POST cannot overwrite a recovery, revive a suspended tab or cross a session boundary',async()=>{
  let at=0;
  const wait=Promise.withResolvers<boolean>();
  const sent:unknown[]=[];
  const queue=createQueue(async ([event],[time])=>{sent.push([event.state,time]);return wait.promise;},()=>at);
  queue.record('crypto','chart','error');
  at=30000;
  const flush=queue.flush();
  at=32000;
  queue.record('crypto','chart','ok');
  await queue.flush();
  assert.equal(sent.length,1);
  wait.resolve(false);
  await flush;
  at=60000;
  await queue.flush();
  assert.deepEqual(sent[1],['ok',{ageMs:28000,failureAgeMs:60000}]);
  at=200000;
  await queue.flush();
  assert.equal(sent.length,2);
  queue.close();
  queue.record('crypto','chart','ok');
  await queue.flush();
  assert.equal(sent.length,2);
});

test('hiding a tab flushes pending deliveries only and removes listeners on logout',async t=>{
  const sent:boolean[]=[];
  const descriptor=Object.getOwnPropertyDescriptor(document,'visibilityState');
  t.after(()=>{
    observeDeliveries();
    if (descriptor) Object.defineProperty(document,'visibilityState',descriptor);
    else Reflect.deleteProperty(document,'visibilityState');
  });
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
  observeDeliveries(async (_events,_times,closing)=>{sent.push(closing);return true;});
  delivered('stocks','chart','ok');
  document.dispatchEvent(new window.Event('visibilitychange'));
  await Promise.resolve();
  window.dispatchEvent(new window.Event('pagehide'));
  delivered('stocks','chart','ok');
  observeDeliveries();
  document.dispatchEvent(new window.Event('visibilitychange'));
  assert.deepEqual(sent,[true]);
});

test('members never request the admin feed', async t => {
  const request = t.mock.method(globalThis,'fetch',async()=>new Response('{}'));
  const {container} = await render(<AccessActor value={{id:'A',role:'member'}}><Monitor/></AccessActor>);
  assert.match(container.textContent!,/restrito/);
  assert.equal(request.mock.callCount(),0);
  assert.equal(container.querySelector('.apiMonitor'),null);
  assert.equal(container.querySelector('.monitorSections'),null);
});

test('warehouse is loaded only on demand and a failed reload clears old numbers', async t => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (path:string, init:RequestInit) => {
    assert.equal(path, '/api/monitor');
    const page = new Headers(init.headers).get('X-Eagle-Warehouse-Page');
    if (!page) return Response.json({ now, samples });
    assert.equal(page, '0');
    if (++requests > 1) return new Response(null, { status: 503 });
    return Response.json({ now, mode:'off', environment:'staging', rows:[], capacity:{level:'normal',percent:42},
      traffic:{totalPagesLastMinute:2,sharedLimit:180,pagesLastMinute:0,perMinute:60} });
  });
  const {container} = await render(<AccessActor value={{id:'A',role:'owner'}}><Monitor/></AccessActor>);
  assert.equal(requests, 0);
  await click(container.querySelector('.monitorSections button:last-child')!);
  assert.match(container.textContent!, /42%/);
  assert.match(container.textContent!, /Preview/);
  await click(container.querySelector('.warehousePages button')!);
  assert.doesNotMatch(container.textContent!, /42%/);
  assert.match(container.textContent!, /indisponível/);
});

test('administrator sees the feed and a failed refresh removes all previous green statuses',async t=>{
  let reads = 0;
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    assert.equal(path,'/api/monitor');
    return ++reads === 1 ? Response.json({now,samples}) : new Response(null,{status:503});
  });
  const visibility = Object.getOwnPropertyDescriptor(document,'visibilityState');
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
  t.after(()=>{ if (visibility) Object.defineProperty(document,'visibilityState',visibility);
    else Reflect.deleteProperty(document,'visibilityState'); });
  const {container} = await render(<AccessActor value={{id:'A',role:'owner'}}><Monitor/></AccessActor>);
  assert.equal(reads,1);
  assert.ok(container.querySelector('.apiSummary .sourceHealth.health-ok'));
  await act(async()=>{container.querySelector<HTMLButtonElement>('.renew')!.click();});
  assert.equal(reads,2);
  assert.equal(container.querySelector('.apiSummary .sourceHealth.health-ok'),null);
  assert.match(container.querySelector('[role=alert]')!.textContent!,/indisponível/);
});

test('research shows partial for mixed route health, independently of arrival order and panel reports',()=>{
  const read=(rows:Sample[])=>liveRows(rows,now).find(r=>r.id==='fmpResearch')!;
  const route=(source:Sample['source'],http:number):Sample=>({source,panel:'',state:'unknown',observed:now,
    direct:{automatic:true,observed:now,http,state:http===200?'ok':'error'}});
  const earnings=route('fmpEarnings',200), economic=route('fmpEconomic',402), ratings=route('fmpRatings',402);
  const items=[earnings,economic,ratings];
  const row=read([...items,{source:'fmpResearch',panel:'economic-calendar',state:'ok',observed:now}]);
  assert.equal(row.item.state,'partial');
  assert.match(row.item.evidence,/Agenda .*HTTP 402/);
  assert.equal(read([...items].reverse()).item.state,'partial');
  assert.equal(read([earnings]).item.state,'partial');
  assert.equal(read([]).item.state,'unknown');
  assert.equal(read(items.map(r=>route(r.source,200))).item.state,'ok');
  assert.equal(read(items.map(r=>route(r.source,402))).item.state,'error');
  assert.equal(read([route('fmpResearch',200)]).item.state,'unknown');
  assert.equal(read(items.map(r=>({...r,direct:{...r.direct!,observed:now-64*60000}}))).item.state,'unknown');
});
