import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import { act, useState } from 'react';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import { cleanup, click, render } from '../../../test/render.mjs';
import { HISTORY_SEARCH } from '../../chart/historyUniverse.ts';
import { originalSymbols } from '../../eagle/sdk.ts';
import { emptyLink } from '../../eagle/connection.ts';
import { MAX_HISTORY_EXPANSIONS } from '../../eagle/historyDemand.ts';
import { emptyPanelData, panelChoices, panelData } from '../panelData.ts';
import ProgramFrame from '../ProgramFrame.tsx';
import { ProgramPanel } from './ProgramPanel.tsx';
import { panelHost } from './panelHost.ts';
import { panelConfig } from './panelConfig.ts';
import { attachPanel } from './panelPool.ts';
import { startPanel, type Response } from './runtime.ts';
import type { HostRequest } from './panelMessages.ts';

const engine = await newQuickJSWASMModuleFromVariant(variant);
const config = { width: 400, accent: 'blue' };
const native = {
  symbol: 'AAPL', timeframe: '1D' as const, daily: [], extended: false, utc: false,
  bars: Array.from({length: 420}, (_, i) => ({
    time: Date.UTC(2024, 0, 1 + i) / 1000, open: 10, high: 12, low: 8, close: 10, volume: i,
  })).filter((_, i) => i % 7 < 5),
};
const prices = panelData(native, 'D', '');
afterEach(cleanup);

function transport(t: TestContext) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const sent: HostRequest[] = [];
  let created = 0, stopped = 0;
  class LocalWorker {
    host = panelHost(engine);
    onmessage?: (event: {data: unknown}) => void;
    constructor() { created++; }
    postMessage(input: HostRequest) {
      const message = structuredClone(input);
      sent.push(message);
      const data = this.host.handle(message);
      if (data) queueMicrotask(() => this.onmessage?.({data: structuredClone(data)}));
    }
    terminate() { this.host.dispose(); stopped++; }
  }
  Object.defineProperty(globalThis, 'Worker', {value: LocalWorker, configurable: true});
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'Worker', prior);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  return { sent, created: () => created, stopped: () => stopped };
}

it('allows events with independent histories before a chart is linked and still waits for chart-dependent code', () => {
  const source = (read: string) => 'function Panel({eagle, bars, ta}) { ' +
    'eagle.events.on("pick", () => {}); ' + read +
    'return <button onClick={()=>eagle.events.emit("refresh")}>Refresh</button> }';
  assert.equal(panelConfig(source('')).needsChart, false);
  assert.equal(panelConfig(source('eagle.history("AAPL");')).needsChart, false);
  assert.equal(panelConfig(source('const last = bars.at(-1);')).needsChart, true);
  assert.equal(panelConfig(source('ta.sma(20);')).needsChart, true);
  assert.deepEqual(panelConfig('//@controls none\n' + source('')).controls, []);
});

it('points to the author call site when an SDK helper rejects a panel request', () => {
  const panel = startPanel(engine, [
    'function Panel({ eagle }) {',
    '  const ticker = "AAPL";',
    '  const bars = eagle.history(ticker, "1D");',
    '  return <p>{bars.length}</p>;',
    '}',
  ].join('\n'), { ...prices, ...config });
  try {
    assert.throws(() => panel.render(), /^Error: Linha 3 · Informe as opções em um objeto\..*eagle\.history/s);
  } finally { panel.dispose(); }
});

it('reuses immutable converted candles, checking the calendar and replacing corrected prices', () => {
  assert.equal(emptyPanelData().bars, emptyPanelData().bars);
  assert.equal(panelData({...native}, 'D', '').bars, prices.bars);
  assert.equal(panelData({...native,liveThrough:1234}, 'D', '').bars, prices.bars);
  const weekly = panelData(native, 'D', '//@universe weekly');
  assert.equal(weekly.universe, panelData({...native}, 'D', '//@universe weekly').universe);
  assert.notEqual(panelData({...native,bars:native.bars.slice()}, 'D', '').bars, prices.bars);
  assert.notEqual(panelData({...native,utc:true}, 'D', '').bars, prices.bars);
  const mixed = { ...emptyPanelData('AAPL'), feeds: [
    {symbol:'MSFT',period:'W',bars:prices.bars}, {symbol:'SPY',period:'1D',bars:prices.bars},
  ] };
  assert.deepEqual(originalSymbols(mixed), ['SPY']);
});

it('sends identical and overlapping windows once per worker while keeping panel state independent', async t => {
  const wire = transport(t);
  const rendered: string[][] = [[],[],[],[]];
  const clients = rendered.map(log => attachPanel(emptyPanelData(), result => {
    assert.ok('tree' in result && typeof result.tree === 'object', JSON.stringify(result));
    log.push(String(result.tree.children[0]));
  }));
  t.after(() => clients.forEach(client => client.close()));
  const code = 'function Panel({eagle,state}) {state.n=(state.n||0)+1; return <p>{state.n+" "+eagle.history("AAPL").length}</p>}';
  clients.forEach(client => client.open(code,config));
  const a = {symbol:'AAPL',period:'D',bars:prices.bars};
  const b = {symbol:'MSFT',period:'D',bars:prices.bars.slice(-10)};
  clients.forEach(client => client.update({history:[a]}));
  await Promise.resolve();
  assert.equal(wire.created(), 2);
  assert.equal(wire.sent.filter(msg => 'code' in msg && msg.prices).length, 2);
  assert.equal(wire.sent.filter(msg => 'update' in msg && 'history' in msg.update && msg.update.history?.[0]?.bars).length, 2);
  assert.deepEqual(rendered, rendered.map(() => ['1 0','2 200']));
  clients[1].update({history:[a,b]});
  const last = wire.sent.at(-1)!;
  assert.ok('update' in last && 'history' in last.update);
  assert.ok(last.historyFrom);
  assert.equal(last.update.history![0].bars, undefined);
  assert.equal(last.update.history![1].bars!.length, 10);
  clients[0].close();
  clients[1].update({width:444});
  await Promise.resolve();
  assert.equal(rendered[1].at(-1), '4 200');
  assert.equal(rendered[2].length, 2);
  clients.forEach(client => client.close());
  assert.equal(wire.stopped(), 2);
});

it('keeps state on live ticks and price corrections, invalidates technicals and restarts on a new ticker', async t => {
  const wire=transport(t);
  const code='function Panel({symbol,bars,state,ta}) {return <button onClick={()=>state.n=(state.n||0)+1}>{[symbol,bars.at(-1).close,ta.sma(2).at(-1),state.n||0].join(" ")}</button>}';
  let change!: (next:typeof prices) => void;
  function Probe() {
    const [current, set] = useState(prices);
    change=set;
    return <ProgramPanel {...current} code={code} accent="blue"/>;
  }
  const {container} = await render(<Probe/>);
  const button = () => container.querySelector('.jsx-view')!.shadowRoot!.querySelector('button')!;
  const settle = () => act(async () => { await new Promise(resolve=>setTimeout(resolve,10)); });
  await settle();
  await click(button());
  await act(async () => change({...prices,liveThrough:Date.now()}));
  assert.equal(button().textContent, 'AAPL 10 10 1');
  assert.ok(wire.sent.some(message => 'clock' in message && !message.prices));
  const bars = [...native.bars.slice(0,-1),{...native.bars.at(-1)!,close:12}];
  await act(async () => change(panelData({...native,bars},'D','')));
  assert.equal(button().textContent, 'AAPL 12 11 1');
  assert.equal(wire.created(),1);
  await act(async () => change(panelData({...native,symbol:'MSFT'},'D','')));
  await settle();
  assert.equal(button().textContent, 'MSFT 10 10 0');
  assert.equal(wire.created(),2);
  assert.equal(wire.stopped(),1);
});

it('uses the bundled catalog only by identity, keeping a second panel’s selection scope private', async t => {
  const wire=transport(t);
  const events:Response[]=[];
  const code='function Panel({eagle}) {return <button onClick={()=>eagle.chart.setSymbol("MSFT")}>Select</button>}';
  const a=attachPanel(prices,result=>events.push(result));
  const b=attachPanel(prices,result=>events.push(result));
  t.after(()=>{ a.close(); b.close(); });
  const link=emptyLink(panelChoices);
  const custom=emptyLink([{symbol:'AAPL',period:'D'}]);
  a.open(code,{...config,link});
  b.open(code,{...config,link:custom});
  a.update({link:{...link,filters:{threshold:5}}});
  a.update({event:{id:0}});
  b.update({event:{id:0}});
  await Promise.resolve();
  assert.equal(wire.created(),1);
  assert.ok(wire.sent[0].catalog && wire.sent[2].catalog);
  assert.equal(wire.sent[1].catalog,undefined);
  assert.equal(link.choices,panelChoices);
  assert.ok(panelChoices.length>100);
  assert.ok('effects' in events[3] && 'error' in events[4]);
  assert.deepEqual(events[3].effects,[{type:'chart',selection:{symbol:'MSFT',period:'D'}}]);
  assert.match(events[4].error,/sem série/);
});

it('does not send a native interval change before selection, while custom intervals remain available', async t => {
  transport(t);
  const code='//@controls interval\nfunction Panel({eagle}) {return <p>{eagle.history("UNKNOWN",{period:"10m"}).length}</p>}';
  const Header=()=>null;
  const {container}=await render(<><ProgramFrame code={code} header={<Header/>}/>
    <ProgramFrame code={'//@interval 10m,1M\n'+code} header={<Header/>}/></>);
  assert.deepEqual([...container.querySelectorAll('select')].map(select=>select.disabled),[true,false]);
  const panel=startPanel(engine,'function Panel({eagle}) {eagle.history("AAPL",{period:"10m"}); eagle.history("AAPL",{period:"1M"}); return <p/>}',{...emptyPanelData(),...config});
  t.after(()=>panel.dispose());
  panel.render();
  assert.deepEqual(panel.requests().map(r=>r.period),['10','M']);
});

it('refreshes only the requested quotes without recalculating prices and history', t => {
  let reads=0;
  const tracked=prices.bars.map(bar=>({...bar,get close(){reads++;return bar.close;}}));
  const code='function Panel({eagle}) {const x=eagle.get("AAPL","sma200"), y=eagle.history("MSFT",{limit:1,fields:["close"]}); return <p>{[x,y.length,eagle.get("TSLA","price")].join(" ")}</p>}';
  const panel=startPanel(engine,code,{...prices,...config,bars:tracked,feeds:[]});
  t.after(()=>panel.dispose());
  panel.render();
  const quotes=(price:number)=>({rows:[{symbol:'TSLA',asOf:'2024-01-02',values:{price}}]});
  panel.render({history:[{symbol:'MSFT',period:'D',bars:tracked}],quotes:quotes(40)});
  assert.ok(reads>=200);
  reads=0;
  const view=panel.render({history:undefined,quotes:quotes(41)});
  assert.ok(typeof view==='object');
  assert.deepEqual(view.children,['10 1 41']);
  assert.equal(reads,0);
});

it('drops former leaders between ranking refreshes without weakening the discovery budget', t => {
  const symbols=HISTORY_SEARCH.slice(0,25).map(item=>item.ticker);
  const code='function Panel({eagle}) { const top=eagle.quotes('+JSON.stringify(symbols)+',{fields:["symbol","price"],sort:"price",order:"desc",limit:24}); for(const row of top.rows) eagle.history(row.symbol,{limit:5000,fields:["close"]}); return <p>{top.total}</p>}';
  const panel=startPanel(engine,code,{...emptyPanelData(),...config});
  t.after(()=>panel.dispose());
  panel.render();
  for(let i=0;i<MAX_HISTORY_EXPANSIONS+2;i++) {
    const rows=symbols.map((symbol,j)=>({symbol,asOf:'2024-02-01',values:{price:i===j?1:2}}));
    panel.render({history:undefined,quotes:{rows}});
    const requests=panel.requests();
    assert.equal(requests.length,24);
    assert.equal(requests.some(r=>r.symbol===symbols[i]),false);
    panel.render({history:requests.map(r=>({...r,bars:prices.bars.slice(-1)}))});
  }
  const loop=startPanel(engine,'function Panel({eagle,state}) {state.n=(state.n||0)+1; eagle.history("AAPL",{limit:state.n}); return <p/>}',{...emptyPanelData(),...config});
  t.after(()=>loop.dispose());
  loop.render();
  const expand=()=>loop.render({history:[{symbol:'AAPL',period:'D',bars:prices.bars.slice(-loop.requests()[0].limit)}]});
  for (let i=0;i<MAX_HISTORY_EXPANSIONS;i++) expand();
  assert.throws(expand,/em ciclo/);
});

it('propagates stale and recovered heads through a worker without treating history as a quote',async t=>{
  transport(t);
  const values:string[]=[];
  const base=emptyPanelData('AAPL','15');
  const panel=attachPanel(base,result=>{
    assert.ok('tree' in result && typeof result.tree==='object');
    values.push(String(result.tree.children[0]));
  });
  t.after(()=>panel.close());
  panel.open(`function Panel({eagle,symbol}) {
    const price=eagle.get(symbol,'price');
    const page=eagle.scan({universe:[symbol],fields:['symbol','price'],filters:{price:{gt:0}}});
    const rows=eagle.history(symbol,{fields:['close'],limit:1});
    return <p>{JSON.stringify([price,page.total,rows.length])}</p>;
  }`,config);
  const key={symbol:'AAPL',period:'15'};
  panel.update({history:[{...key,bars:prices.bars.slice(-1)}]});
  panel.update({history:[{...key,incomplete:true}]});
  panel.update({history:[key]});
  await Promise.resolve();
  assert.deepEqual(values,['[null,0,0]','[10,1,1]','[null,0,1]','[10,1,1]']);
});
