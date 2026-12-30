import { act } from 'react';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, click, dispatch, key, pointer, render } from '../../test/render.mjs';
import { ApiMonitor } from './ApiMonitor.tsx';
import { liveRows, worst, type MonitorSample } from './status.ts';

afterEach(cleanup);
const now = Date.UTC(2026,11,28,15);
const delay = {expectedMs:900000,observedMs:908000,toleranceMs:30000,marketOpen:true};
const chart: MonitorSample = {source:'stocks', panel:'chart', observed:now-12000, state:'ok',
  delivery:{delay,origin:'mixed',complete:true},ms:124};
const route: MonitorSample = {source:'stocks', panel:'',observed:now, state:'ok', origin:'cache',
  dataAt:now-900000, direct:{automatic:true,observed:now-1000,state:'error',http:403,ms:600}};
function stocks(...samples:MonitorSample[]) {
  return liveRows(samples,now).find(row=>row.id === 'stocks')!;
}
const signal = (sample:MonitorSample) => stocks(sample).links[0].state;
const view = (...samples:MonitorSample[]) => render(<ApiMonitor samples={samples} now={now}
  reload={()=>assert.fail('unexpected reload')} refreshing={false} failed={false}/>);
const tip = () => document.querySelector('[role=tooltip]');
const stockRow = (container:Element) => container.querySelector('[aria-controls="detail-stocks"]')!.closest('.apiSummary')!;

test('only measured panel delays within tolerance become blue and never change the provider',()=>{
  const read = (change:Partial<typeof delay>)=>signal({...chart,delivery:{delay:{...delay,...change}}});
  assert.equal(stocks(route,chart).item.state,'error');
  assert.equal(signal(chart),'expected');
  assert.equal(read({observedMs:930000}),'expected');
  assert.equal(read({observedMs:930001}),'stale');
  assert.equal(read({observedMs:5000}),'ok');
  assert.equal(read({expectedMs:0,observedMs:5000}),'ok');
  assert.equal(read({marketOpen:false,observedMs:86400000}),'ok');
  assert.equal(read({toleranceMs:NaN}),'ok');
  assert.equal(read({observedMs:-1}),'ok');
  assert.equal(signal({...chart,delivery:undefined,dataAt:now-900000,origin:'cache'}),'ok');
  for (const origin of ['cache','warehouse','upstream','mixed'] as const) {
    assert.equal(signal({...chart,delivery:{origin}}),'ok');
  }
});

test('expired, missing, partial and failing deliveries retain their own priority',()=>{
  assert.equal(signal({...chart,observed:now-600001}),'unknown');
  assert.equal(signal({...chart,observed:now+60001}),'unknown');
  assert.equal(signal({...chart,observed:NaN}),'unknown');
  assert.equal(signal({...chart,delivery:{delay,complete:false}}),'partial');
  for (const state of ['error','stale','unknown','partial'] as const) assert.equal(signal({...chart,state}),state);
  const links=stocks(chart,{...chart,panel:'watchlist',state:'partial'},{...chart,panel:'screener',state:'stale'}).links;
  assert.equal(worst(links),'stale');
  assert.equal(worst(links.slice(0,2)),'partial');
  assert.equal(worst([links[0],links[3]]),'unknown');
  assert.equal(worst([links[0]]),'expected');
});

test('keyboard and click show one accessible card without expanding, fetching or leaking API metrics',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('{}'));
  const {container}=await view(chart,route);
  const row=stockRow(container);
  const button=row.querySelector<HTMLButtonElement>('.linkTag')!;
  await act(async()=>button.focus());
  assert.equal(button.getAttribute('aria-describedby'),tip()!.id);
  assert.match(tip()!.textContent!,/Atraso previsto.*Armazém \+ API.*Completa.*15 min e 08 s.*124 ms.*Há 12 segundos/);
  assert.doesNotMatch(tip()!.textContent!,/403|600 ms/);
  assert.equal(row.querySelector('.lineButton')!.getAttribute('aria-expanded'),'false');
  await key(button,'Escape');
  assert.equal(tip(),null);
  await click(row.querySelector('.sourceHealth'));
  assert.match(tip()!.textContent!,/Falha.*Verificação automática.*403.*600 ms/);
  await click(button);
  assert.equal(document.querySelectorAll('[role=tooltip]').length,1);
  await pointer(document.body,'pointerdown',0,0);
  assert.equal(tip(),null);
  assert.equal(fetch.mock.callCount(),0);
});

test('no signal, an expired delivery and an active delivery are distinguishable with the current API',async ()=>{
  const {container}=await view(route,{...chart,ms:undefined,delivery:undefined},
    {...chart,observed:now-19*60000,panel:'watchlist'});
  const row=stockRow(container);
  const [active,expired,missing]=row.querySelectorAll<HTMLButtonElement>('.linkTag');
  assert.ok(missing.querySelector('.noSignal'));
  assert.equal(expired.querySelector('.noSignal'),null);
  await click(missing);
  assert.match(tip()!.textContent!,/Sem registro.*Nenhum sinal/);
  await click(expired);
  assert.match(tip()!.textContent!,/Sem confirmação.*Há 19 min.*Último estadoOperacional.*expirou após 18 min/);
  assert.doesNotMatch(tip()!.textContent!,/Armazém|Completa|Atraso previsto/);
  await click(active);
  assert.match(tip()!.textContent!,/Operacional.*Último sinal/);
  assert.doesNotMatch(tip()!.textContent!,/Origem|Integridade|Atraso|Tempo de resposta|403/);
  await dispatch(row,new window.Event('scroll'));
  assert.equal(tip(),null);
});

test('hover opens after a short pause and unmount closes the portal',async()=>{
  const {container,unmount}=await view(chart);
  const button=stockRow(container).querySelector('.linkTag')!;
  await pointer(button,'pointerover',10,10);
  assert.equal(tip(),null);
  await act(async()=>{ await new Promise(resolve=>window.setTimeout(resolve,340)); });
  assert.match(tip()!.textContent!,/Atraso previsto/);
  await unmount();
  assert.equal(tip(),null);
});

test('the card follows the panel in Eagle layout coordinates at every dashboard scale', async t=>{
  const {container}=await view(chart);
  const button=stockRow(container).querySelector<HTMLButtonElement>('.linkTag')!;
  const style=document.documentElement.style;
  const initial=style.getPropertyValue('--dashboard-scale');
  t.after(()=>{style.setProperty('--dashboard-scale',initial);});
  for(const scale of [0.85,1,1.15]) {
    style.setProperty('--dashboard-scale',String(scale));
    button.getBoundingClientRect=()=>new window.DOMRect(200*scale,100*scale,60*scale,20*scale);
    await click(button);
    const card=tip() as HTMLElement;
    // jsdom has no layout, so the zero-width card starts at the anchor's center.
    assert.ok(Math.abs(parseFloat(card.style.left)-230)<0.01);
    assert.ok(Math.abs(parseFloat(card.style.top)-130)<0.01);
    await key(button,'Escape');
  }
});

test('a provider card separates a degraded route from a measured cooldown',async()=>{
  const {container}=await view({...route,origin:'unknown',state:'stale',
    direct:{automatic:true,observed:now-1000,state:'error',http:429,retryAt:now+600000}});
  await click(stockRow(container).querySelector('.sourceHealth'));
  assert.match(tip()!.textContent!,/HTTP 429.*Última rotaRota do Eagle · Atrasada.*Nova tentativa a partir de.*15:10/);
});

test('a provider card retains individual research statuses and HTTP failures',async()=>{
  const {container}=await view({...route,source:'fmpEconomic'});
  const row=container.querySelector('[aria-controls="detail-fmpResearch"]')!.closest('.apiSummary')!;
  await click(row.querySelector('.sourceHealth'));
  assert.match(tip()!.textContent!,/Parcial.*ResultadosA verificar.*AgendaFalha · HTTP 403.*RatingsA verificar/);
});
