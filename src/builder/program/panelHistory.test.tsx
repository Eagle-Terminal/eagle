import '../../../test/historyPilotEnv.mjs';
import { afterEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { cleanup, render } from '../../../test/render.mjs';
import { loadPanelQuotes } from '../../chart/sharedQuotes.ts';
import { observeDailyRevision } from '../../chart/dailyRevision.ts';
import { useMetricSnapshots } from '../../metrics/useMetrics.ts';
import { configureHistoryCache, historyCacheStats, useHistorySeries } from '../../chart/historyPilot.ts';
import { HISTORY_SEARCH, HISTORY_PILOT_SYMBOLS } from '../../chart/historyUniverse.ts';
import { createSDKBridge } from '../../eagle/sdk.ts';
import { MAX_HISTORY_BARS, MAX_HISTORY_DEMANDS, reserveHistory, type HistoryDemand } from '../../eagle/historyDemand.ts';
import { emptyPanelData } from '../panelData.ts';
import { usePanelHistory } from '../usePanelHistory.ts';
import { applyHistoryUpdate, historyUpdate, sameRequests } from './panelHistory.ts';

afterEach(async () => {
  await cleanup();
  configureHistoryCache({ reset: true });
});

it('discovers all explicit SDK reads with an empty chart, including cached reads on the next render', () => {
  const calls: HistoryDemand[] = [];
  const sdk = createSDKBridge(emptyPanelData(), undefined, request => calls.push(request));
  const read = (...args: unknown[]) => JSON.parse(sdk.request(JSON.stringify(args)));
  const symbols = HISTORY_PILOT_SYMBOLS.slice(0, 7);
  for (let pass = 0; pass < 2; pass++) {
    sdk.reset();
    calls.length = 0;
    for (const ticker of symbols) {
      assert.deepEqual(read('history', ticker.toLowerCase(), { period: '1D', fields: ['date','close'], limit: 64 }), { result: [] });
    }
    assert.deepEqual(calls, symbols.map(symbol => ({ symbol, period: 'D', limit: 64 })));
    assert.deepEqual(read('get', symbols[0], 'price'), { result: null });
    assert.deepEqual(read('history', symbols[1], { period: '15m' }), { result: [] });
    assert.deepEqual(read('security', symbols[2], 'W', 'close'), { result: [] });
    assert.deepEqual(read('securityLowerTF', symbols[3], '5'), { result: [] });
    assert.deepEqual(calls.slice(7).map(r => r.period), ['D', '15', 'W', '5']);
  }
});

it('limits distinct series, rejects malformed reads before discovery and keeps CSV offline', () => {
  const calls: HistoryDemand[] = [];
  const data = emptyPanelData();
  const sdk = createSDKBridge(data, undefined, demand => calls.push(demand));
  const read = (symbol: string, limit: number) => JSON.parse(sdk.request(JSON.stringify(['history', symbol, { limit }])));
  sdk.reset();
  assert.ok(read(HISTORY_SEARCH[0].ticker, 5001).error);
  assert.ok(read(' ', 10).error);
  assert.equal(calls.length, 0);
  for (const { ticker } of HISTORY_SEARCH.slice(0, MAX_HISTORY_DEMANDS)) {
    assert.deepEqual(read(ticker, 100), { result: [] });
  }
  assert.match(read(HISTORY_SEARCH[MAX_HISTORY_DEMANDS].ticker, 1).error, /128 combinações/);
  assert.equal(calls.length, MAX_HISTORY_DEMANDS);
  const csv = createSDKBridge({ ...data, source: 'csv' }, undefined, () => assert.fail('Unexpected online read'));
  csv.reset();
  assert.deepEqual(JSON.parse(csv.request(JSON.stringify(['history', HISTORY_SEARCH[0].ticker]))), { result: [] });
});

it('reserves the largest lookback per canonical interval, rejecting excess atomically', () => {
  const requests = new Map<string, HistoryDemand>();
  const reserve = (symbol: string, period: string, limit: number) => reserveHistory(requests, { symbol, period, limit });
  const [first, ...others] = HISTORY_SEARCH.slice(0, 24).map(row => row.ticker);
  assert.equal(reserve(first, '1D', 500), true);
  assert.equal(reserve(first, 'D', 100), false);
  assert.equal(reserve(first, 'D', 4999), true);
  for (const ticker of others) reserve(ticker, 'D', 5000);
  assert.equal(reserve(first, '1440', 1), true); // A 1440-minute candle is not a daily session.
  assert.throws(() => reserve(first, '1D', 5000), /120.000 barras/);
  assert.equal(requests.size, 25);
  assert.deepEqual([...requests.values()][0], {symbol:first, period:'D', limit:4999});
  assert.equal([...requests.values()].reduce((sum,r) => sum + r.limit, 0), MAX_HISTORY_BARS);
  assert.throws(() => reserve(first, '0', 1), /Intervalo/);
  assert.throws(() => reserve(first, '1W', 1.1), /limit/);
});

it('admits 24 large histories on discovery and cache hits, sharing different projections without reserving twice', () => {
  const calls: HistoryDemand[] = [];
  const sdk = createSDKBridge(emptyPanelData(), undefined, demand => calls.push(demand));
  const read = (index: number, limit: number, fields?: string[]) =>
    JSON.parse(sdk.request(JSON.stringify(['history', HISTORY_SEARCH[index].ticker, { limit, fields }])));
  for (let pass = 0; pass < 2; pass++) {
    calls.length = 0;
    sdk.reset();
    for (let i = 0; i < 24; i++) assert.deepEqual(read(i, 5000), { result: [] });
    assert.deepEqual(read(0, 5000, ['close']), { result: [] });
    assert.match(read(24, 1).error, /120.000 barras/);
    assert.equal(calls.length, 25);
  }
});

it('charges projected output even on a cached series, independently from the candle budget', () => {
  const symbol = HISTORY_SEARCH[0].ticker;
  const bars = Array.from({length:5000}, (_,i) => ({
    date:'', openTime:2*i, closeTime:2*i+1, open:i, high:i, low:i, close:i, volume:i,
  }));
  const sdk = createSDKBridge({ ...emptyPanelData(symbol), bars }, undefined, () => {});
  const read = (fields: string[]) => JSON.parse(sdk.request(JSON.stringify(['history', symbol, {limit:5000,fields}])));
  sdk.reset();
  for (let i = 0; i < 10; i++) assert.equal(read(['close']).result.length, 5000);
  assert.match(read(['open','high','low','close','volume']).error, /Resposta do SDK/);
  sdk.reset();
  assert.equal(read(['open','high','low','close','volume']).result.length, 5000);
});

it('transfers only changed series to the panel, discarding deselected symbols', () => {
  const [a,b,c] = HISTORY_PILOT_SYMBOLS.map(symbol => ({ symbol, period: 'D', bars: [] }));
  const initial = [a,b];
  assert.equal(historyUpdate(initial, [a,{...b}]), undefined);
  const update = historyUpdate(initial, [b,c])!;
  assert.equal('bars' in update[0], false);
  assert.equal(update[1].bars, c.bars);
  const next = applyHistoryUpdate(initial, update);
  assert.equal(next[0], b);
  assert.deepEqual(next, [b,c]);
  assert.deepEqual(applyHistoryUpdate(next, historyUpdate(next, [])!), []);
  assert.throws(() => applyHistoryUpdate([], update));
  assert.equal(sameRequests([{...a,limit:10}], [{...a,limit:11}]), false);
});

it('groups requests by native series, ignores unknown tickers and retries unavailable history', async t => {
  const calls: string[] = [];
  const symbols = HISTORY_PILOT_SYMBOLS.slice(0, 7);
  const base = emptyPanelData();
  const requests = symbols.flatMap(symbol => ['D','1D','W'].map(period => ({symbol, period, limit: 20})));
  requests.push({ symbol: 'unknown/asset', period: 'D', limit: 1 });
  let active = 0, peak = 0;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    calls.push(path);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return new Response(null, { status: 503 });
  });
  let result!: ReturnType<typeof usePanelHistory>;
  function Probe() {
    result = usePanelHistory(requests, base);
    return null;
  }
  await render(<Probe/>);
  const expected = symbols.map(symbol => '/api/chart-history?symbol=' + symbol + '&interval=1D').sort();
  assert.deepEqual([...calls].sort(), expected);
  assert.equal(peak, 3);
  assert.equal(result.loading, false);
  assert.deepEqual(result.feeds, []);
  assert.equal(result.missing.length, symbols.length * 2 + 1);
  assert.ok(result.retry);
  await act(async () => result.retry!());
  assert.deepEqual(calls.slice(symbols.length).sort(), expected);
});

it('shares 100 small series between panels without shrinking a separate 5000-bar lookback', async t => {
  const requests = HISTORY_SEARCH.slice(0, 101).map(({ticker},i) =>
    ({ symbol:ticker, period:'D', limit:i ? 100 : 5000 }));
  const base = emptyPanelData();
  const days = Array.from({length:7000}, (_,i) => ({
    time:Date.UTC(2000,0,i+3)/1000, open:i, high:i, low:i, close:i, volume:i,
  })).filter((_,i) => i%7<5);
  const calls: string[] = [];
  let active=0, peak=0;
  t.mock.method(globalThis, 'fetch', async (path:string) => {
    peak=Math.max(peak,++active);
    calls.push(path);
    await Promise.resolve();
    active--;
    const params=new URL(path,'http://localhost').searchParams;
    const before=Number(params.get('before'))||Infinity;
    const amount=Number(params.get('bars'))||750;
    const bars=days.filter(b=>b.time<before).slice(-amount);
    return new Response(JSON.stringify({bars}), {headers:{'X-Eagle-History-TTL':'60000'}});
  });
  const results: ReturnType<typeof usePanelHistory>[] = [];
  function Probe({id}:{id:number}) {
    results[id]=usePanelHistory(requests,base);
    return null;
  }
  await render(<><Probe id={0}/><Probe id={1}/></>);
  assert.equal(calls.length,102);
  assert.equal(peak,3);
  assert.equal(calls.filter(url => url.includes('bars=4250')).length,1);
  for (const result of results) {
    assert.deepEqual(result.missing,[]);
    assert.equal(result.feeds.length,101);
    assert.equal(result.feeds.filter(feed=>feed.bars.length===100).length,100);
    assert.equal(result.feeds.find(feed=>feed.symbol===requests[0].symbol)!.bars.length,5000);
  }
  assert.ok(results[0].feeds.every((feed,i)=>feed.bars===results[1].feeds[i].bars));
});

it('rejects an oversized worker batch as a whole before starting any fetch', async t => {
  const fetch=t.mock.method(globalThis,'fetch',async () => new Response(null,{status:503}));
  const requests=HISTORY_SEARCH.slice(0,25).map(({ticker})=>({symbol:ticker,period:'D',limit:5000}));
  let result!:ReturnType<typeof usePanelHistory>;
  function Probe() {
    result=usePanelHistory(requests,emptyPanelData());
    return null;
  }
  await render(<Probe/>);
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(result.feeds,[]);
  assert.match(result.missing[0],/120.000 barras/);
  assert.equal(result.retry,undefined);
});

it('preserves an earlier chart cutoff across DST and shares the daily page with complete weeks', async t => {
  const symbol=HISTORY_PILOT_SYMBOLS[0];
  const requests=['D','W'].map(period=>({symbol,period,limit:2}));
  const days=Array.from({length:15},(_,i)=>({
    time:Date.UTC(2025,2,3+i)/1000,open:i,high:i,low:i,close:i,volume:i,
  })).filter((_,i)=>i%7<5);
  const fetch=t.mock.method(globalThis,'fetch',async () =>
    new Response(JSON.stringify({bars:days,reachedStart:true}), {headers:{'X-Eagle-History-TTL':'60000'}}));
  let result!:ReturnType<typeof usePanelHistory>;
  let rewind!:(instant:number)=>void;
  function Probe() {
    const [liveThrough,set]=useState<number>();
    rewind=set;
    result=usePanelHistory(requests,{...emptyPanelData(),liveThrough});
    return null;
  }
  await render(<Probe/>);
  assert.deepEqual(result.feeds.find(f=>f.period==='W')!.bars.map(bar=>bar.closeTime),
    [Date.UTC(2025,2,7,21)-1,Date.UTC(2025,2,14,20)-1]);
  await act(async () => rewind(Date.UTC(2025,2,7,20,59)));
  assert.deepEqual(result.feeds.find(f=>f.period==='D')!.bars.map(bar=>bar.date),['2025-03-05','2025-03-06']);
  assert.deepEqual(result.missing,[symbol+' · W']);
  assert.equal(fetch.mock.callCount(),1);
});

it('bounds grouped native lookbacks before requesting older pages', async t => {
  const requests=HISTORY_SEARCH.slice(0,30).map(({ticker})=>({symbol:ticker,period:'12M',limit:30}));
  const older:number[]=[];
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    const params=new URL(path,'http://localhost').searchParams;
    const before=params.has('before');
    if (before) older.push(Number(params.get('bars')));
    const bars=before ? [] : [{time:Date.UTC(2025,2,3)/1000,open:1,high:1,low:1,close:1,volume:0}];
    return new Response(JSON.stringify({bars,reachedStart:before}),{headers:{'X-Eagle-History-TTL':'60000'}});
  });
  let result!:ReturnType<typeof usePanelHistory>;
  function Probe() {
    result=usePanelHistory(requests,emptyPanelData());
    return null;
  }
  await render(<Probe/>);
  assert.equal(older.length,requests.length);
  assert.equal(older.reduce((sum,n)=>sum+n,requests.length),MAX_HISTORY_BARS);
  assert.equal(result.missing.length,requests.length);
});

it('shares three slots between quotes and history and never shows pre-adjustment bars after a failed reload', async t => {
  const base=emptyPanelData();
  const stocks=HISTORY_PILOT_SYMBOLS.slice(0,12);
  const demands=stocks.map(symbol=>({symbol,period:'D',limit:1}));
  const bars=[{time: Date.parse('2026-10-12')/1000,open:100,high:100,low:100,close:100,volume:15}];
  let revision=1, active=0, peak=0, calls=0;
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    const params=new URL(path,'http://localhost').searchParams;
    peak=Math.max(peak,++active);
    await Promise.resolve();
    active--;
    const headers={'X-Eagle-History-TTL':'60000'};
    if (params.has('symbols')) {
      const rows=stocks.map(symbol=>({symbol,asOf:'2026-10-12',values:{price:50},revision:2}));
      return Response.json({rows},{headers});
    }
    calls++;
    if (revision===2) return new Response(null,{status:503});
    return Response.json({bars,revision},{headers});
  });
  let result!:ReturnType<typeof usePanelHistory>;
  function Probe(){ result=usePanelHistory(demands,base);return null; }
  await render(<Probe/>);
  assert.equal(result.feeds.length,12);
  assert.equal(calls,12);
  revision=2;
  await act(async()=>{ await loadPanelQuotes({symbols:stocks,fields:['price'],directory:false}); });
  assert.equal(result.feeds.length,0);
  assert.equal(result.missing.length,12);
  assert.ok(result.retry);
  assert.equal(calls,24);
  assert.equal(peak,3);
  assert.equal(historyCacheStats().bars,0);
  assert.equal(observeDailyRevision(stocks[0],1),false);
});

it('does not pin 128 full intraday opening pages for tiny supplemental windows',async t=>{
  const stocks=HISTORY_SEARCH.filter(x=>!x.ticker.endsWith('USD')).slice(0,128);
  const base=emptyPanelData();
  const demands=stocks.map(({ticker})=>({symbol:ticker,period:'5',limit:1}));
  const bars=Array.from({length:1920},(_,i)=>({
    time:Date.parse('2026-10-16T16:00:00Z')/1000-(1920-i)*300,open:1,high:2,low:1,close:2,volume:3,
  }));
  let peak=0, active=0;
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    const symbols=new URL(path,'http://localhost').searchParams.get('symbols');
    const headers={'X-Eagle-History-TTL':'60000'};
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    return symbols ? Response.json({rows:symbols.split(',').map(symbol=>({
      symbol,values:{volume:3},asOf:'2026-10-16',
    }))},{headers}) : Response.json({bars},{headers});
  });
  let result!:ReturnType<typeof usePanelHistory>;
  function Probe(){ result=usePanelHistory(demands,base); return null; }
  await Promise.all([render(<Probe/>),loadPanelQuotes({symbols:stocks.map(s=>s.ticker),fields:['volume'],directory:false})]);
  assert.equal(peak,3);
  assert.equal(result.feeds.length,128);
  const {bars:held,maxBars}=historyCacheStats();
  assert.ok(held<=maxBars, 'retained '+held+' of '+maxBars+' bars');
});

it('rejects a late historical prefix when a quote advances the split revision',async t=>{
  const base=emptyPanelData();
  const requests=[{symbol:'MSFT',period:'D',limit:2}];
  const bars=[{time:Date.parse('2026-10-12')/1000,open:100,high:100,low:100,close:100,volume:15}];
  let revision=1;
  let finish!:(r:Response)=>void;
  const headers={'X-Eagle-History-TTL':'60000'};
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    if (path.includes('before=')) return new Promise<Response>(resolve=>{finish=resolve;});
    if (revision===1) return Response.json({bars,revision},{headers});
    const adjusted=bars.map(b=>({...b,open:50,high:50,low:50,close:50}));
    return Response.json({bars:[{...adjusted[0],time:adjusted[0].time-86400},...adjusted],revision},{headers});
  });
  let result!:ReturnType<typeof usePanelHistory>;
  function Probe(){ result=usePanelHistory(requests,base);return null; }
  await render(<Probe/>);
  assert.ok(result.loading);
  revision=2;
  await act(async()=>{ observeDailyRevision('MSFT',revision); });
  await act(async()=>{ finish(Response.json({bars:[{...bars[0],time:bars[0].time-86400}],revision:1},{headers})); });
  assert.deepEqual(result.feeds[0].bars.map(b=>b.close),[50,50]);
  assert.equal(result.loading,false);
});

it('shares the daily SPY head with catalog benchmarks, the native chart and panel histories',async t=>{
  const paths:string[]=[];
  const base=emptyPanelData();
  const requests=[{symbol:'SPY',period:'D',limit:1}];
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    paths.push(path);
    const bars=[{time:Date.parse('2026-10-12')/1000,open:90,high:100,low:90,close:100,volume:15}];
    const value=path.startsWith('/api/chart-history') ? {bars} : {};
    return Response.json(value,{headers:{'X-Eagle-History-TTL':'60000'}});
  });
  function Probe(){
    useHistorySeries(['SPY'],'1D');
    usePanelHistory(requests,base);
    useMetricSnapshots(['SPY'],true);
    return null;
  }
  await render(<><Probe/><Probe/></>);
  assert.equal(paths.filter(path=>path==='/api/chart-history?symbol=SPY&interval=1D').length,1);
  assert.equal(paths.filter(path=>path.includes('bars=1600')).length,1);
});

it('does not use a superseded daily close to calculate market capitalization',async t=>{
  observeDailyRevision('MSFT',2);
  let snapshot!:ReturnType<typeof useMetricSnapshots>;
  let closeRequests=0;
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    if (path.includes('metric-inputs')) return Response.json({profile:{sharesOutstanding:100}});
    closeRequests++;
    const close=closeRequests===1 ? 100 : 50;
    return Response.json({revision:closeRequests===1 ? 1 : 3,bars:[{time:Date.parse('2026-10-12')/1000,close}]});
  });
  function Probe(){snapshot=useMetricSnapshots(['MSFT'],'capitalization');return null;}
  await render(<Probe/>);
  const settle=async()=>{ for(let i=0;i<100 && !snapshot.MSFT;i++) await act(async()=>{ await new Promise(resolve=>setTimeout(resolve,5)); }); };
  await settle();
  assert.equal(closeRequests,1);
  assert.equal(snapshot.MSFT.values['LAB-10003'],undefined);
  await act(async()=>{observeDailyRevision('MSFT',3);});
  await settle();
  assert.equal(snapshot.MSFT.values['LAB-10003'],5000);
});

it('marks a full but incomplete daily window as unavailable for market fields and permits a retry',async t=>{
  const bars=Array.from({length:420},(_,i)=>({
    time:Date.UTC(2026,11,16-(419-i))/1000,open:48,high:49,low:48,close:48.46,volume:20,
  })).filter(b=>![0,6].includes(new Date(b.time*1000).getUTCDay()));
  const requests=[{symbol:'IRDM',period:'D',limit:300}];
  const base=emptyPanelData('IRDM');
  let complete=false;
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({bars,complete,reachedStart:true},
    {headers:{'X-Eagle-History-TTL':'60000'}}));
  let result!:ReturnType<typeof usePanelHistory>;
  function Probe(){result=usePanelHistory(requests,base);return null;}
  await render(<Probe/>);
  assert.equal(result.feeds[0].bars.length,300);
  assert.deepEqual(result.missing,['IRDM · D']);
  assert.ok(result.retry);
  function sdkRead(feeds:typeof result.feeds){
    const rows=complete ? [{symbol:'IRDM',asOf:'2026-12-16',values:{price:48.46}}] : [];
    const sdk=createSDKBridge({...base,feeds,originalSymbols:[]},undefined,()=>{}, {data:{rows},request:()=>{}});
    sdk.reset();
    return (...args:unknown[])=>JSON.parse(sdk.request(JSON.stringify(args))).result;
  }
  const read=sdkRead(result.feeds);
  assert.deepEqual(read('get','IRDM',['beta']),{beta:null});
  assert.deepEqual(read('history','IRDM',{limit:1,fields:['close']}),[{close:48.46}]);
  assert.deepEqual(read('get','IRDM',['price','MARKET_CAP']),{price:null,MARKET_CAP:null});
  const query={universe:['IRDM'],fields:['price','beta'],filters:{price:{gt:40}}};
  assert.equal(read('scan',query).total,0);
  complete=true;
  await act(async()=>result.retry!());
  assert.equal(fetch.mock.callCount(),2);
  assert.deepEqual(result.missing,[]);
  assert.equal(result.retry,undefined);
  assert.equal(sdkRead(result.feeds)('scan',query).total,1);
});

it('sends changes of head status to workers even when every immutable candle is unchanged',()=>{
  const current={symbol:'IRDM',period:'D',bars:[]};
  const pending={...current,incomplete:true};
  const update=historyUpdate([current],[pending])!;
  assert.equal('bars' in update[0],false);
  const old=applyHistoryUpdate([current],update);
  assert.equal(old[0].incomplete,true);
  assert.equal(old[0].bars,current.bars);
  const recovered=applyHistoryUpdate(old,historyUpdate(old,[current])!);
  assert.equal(recovered[0].incomplete,undefined);
  assert.equal(recovered[0].bars,current.bars);
});
