import {act} from 'react';
import {cleanup, render, click} from '../../test/render.mjs';
import assert from 'node:assert/strict';
import {test,afterEach} from 'node:test';
import {AccessActor} from '../access/actor.ts';
import {Monitor} from './Monitor.tsx';
import {ApiMonitor} from './ApiMonitor.tsx';
import {sourceIds, type Delivery, type Sample} from './catalog.ts';
import {createQueue, storageState} from './delivery.ts';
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

test('queue is limited to declared pairs and retains the worst state per batch', async () => {
  const batches:Delivery[][] = [];
  const queue = createQueue(async batch=>{batches.push(batch);return true;});
  queue.record('stocks','chart','error');
  queue.record('stocks','chart','ok');
  queue.record('auth','chart','ok');
  queue.record('stocks','chart');
  await queue.flush();
  assert.deepEqual(batches,[[{source:'stocks',panel:'chart',state:'error'}]]);
  queue.record('stocks','chart','ok');
  queue.close();
  await queue.flush();
  assert.equal(batches.length,1);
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
