import { checkMinutes } from './schedule.ts';
import { APP_CATALOG } from '../dashboard/catalog.ts';
import { catalog, researchSources, type ProbeId, sourceIds, order, type Health, type Sample } from './catalog.ts';

export const healthLabel = { error:'Falha', stale:'Atrasada', partial:'Parcial', unknown:'A verificar', ok:'Operacional' };
export const panelLabels = { ...healthLabel, stale:'Desatualizado', unknown:'Sem confirmação', expected:'Atraso previsto' };
export type Signal = keyof typeof panelLabels;
const severity: Signal[] = ['error','stale','partial','unknown','expected','ok'];
export const origins = {warehouse:'Armazém', upstream:'API', cache:'Cache', mixed:'Armazém + API'};

// Optional evidence for a specific panel delivery. The current snapshot only
// confirms receipt. Route timestamps, cache hits and HTTP times are independent.
type Delay = { expectedMs:number; observedMs:number; toleranceMs:number; marketOpen:boolean };
export type MonitorSample = Sample & {
  delivery?: {
    origin?: keyof typeof origins;
    complete?: boolean;
    delay?: Delay;
  };
};
export type Consumer = {
  name:string; full:string; state:Signal; sample?:MonitorSample; delay?:Delay;
};
export function worst(items: readonly Consumer[]): Signal {
  return severity.find(state => items.some(item => item.state === state)) ?? 'unknown';
}
const names: Record<string,string> = {
  ...Object.fromEntries(APP_CATALOG.map(p => [p.kind,p.name])),
  'position-size-calculator':'Position Size', 'market-breadth':'Breadth', 'dex-volume':'DEX Volume',
  'on-chain-cvd':'CVD', 'dex-rvol':'DEX RVOL', 'whale-volume':'Whale', 'cot-positioning':'COT',
  'upgrades-downgrades':'Ratings', 'earnings-calendar':'Earnings', 'economic-calendar':'Economic',
  'performance-chart':'Performance', workspace:'Workspace', terminal:'Todo o Eagle', builder:'Builder',
  library:'Biblioteca', search:'Busca de ativos', journal:'Journal', screener:'Screener',
};
export function normalize(text:string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
}
export function splitLinks(links:Consumer[], expanded:boolean, query:string, limit = 3) {
  const matches = (c:Consumer) => normalize(c.name).includes(query) || normalize(c.full).includes(query);
  const sorted = query ? [...links.filter(matches),...links.filter(c => !matches(c))] : links;
  return {visible:expanded ? sorted : sorted.slice(0,limit), hidden:expanded ? [] : sorted.slice(limit)};
}

// Silence expires observations, never declares outages. Only apply the provider's
// data-age rules while classifying fresh responses, not on historical requests.
const minutes: Record<Sample['source'],number> = {
  stocks:10, crypto:10, news:15, assets:1440, fmp:1440, short:1440, sec:1440, fmpResearch:150, fmpEarnings:150, fmpEconomic:150, fmpRatings:150,
  close:60, dex:35, cot:120, fear:75, aaii:125, bea:125, fed:75, ecb:75, auth:10, storage:15,
};
export function signalMinutes(item:Sample) {
  return item.panel ? Math.min(minutes[item.source],65) : minutes[item.source];
}
export function stateOf(item: Sample | undefined, now:number):Health {
  if (!item || !order.includes(item.state) || !Number.isSafeInteger(item.observed) || item.observed <= 0 || item.observed > now + 60_000 ||
    now - item.observed > 60000 * signalMinutes(item)) return 'unknown';
  if (!item.panel && item.state === 'ok' && item.origin === 'cache') return 'partial';
  return item.state;
}
function panelReading(sample:MonitorSample|undefined, now:number): Pick<Consumer,'state'|'delay'> {
  const state = stateOf(sample,now);
  if (state !== 'ok' && state !== 'partial') return {state};
  const partial = state === 'partial' || sample?.delivery?.complete === false;
  const delay = sample?.delivery?.delay;
  if (delay?.marketOpen === true && [delay.expectedMs,delay.observedMs,delay.toleranceMs].every(ms => Number.isSafeInteger(ms) && ms >= 0)) {
    const difference = delay.observedMs - delay.expectedMs;
    if (difference > delay.toleranceMs) return {state:'stale',delay};
    if (partial) return {state:'partial',delay};
    if (delay.expectedMs > 0 && delay.observedMs > 0 && Math.abs(difference) <= delay.toleranceMs) return {state:'expected',delay};
    return {state,delay};
  }
  return {state:partial ? 'partial' : state};
}
export function stamp(t?:number) {
  if (!t) return '—';
  return new Date(t).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'UTC'}).replace(',',' ·');
}
function reading(id:ProbeId, route:Sample|undefined, period:number, now:number) {
  const check = route?.direct;
  const valid = check && now >= check.observed - 60_000 &&
    now - check.observed <= (period + 3) * 60_000;
  const sample: Sample | undefined = valid ? {source:id,panel:'',origin:'upstream',...check} : route;
  const state = valid ? check.state : stateOf(sample,now);
  const origin = sample && ({cache:'Cache',upstream:'Origem',unknown:'Rota do Eagle',panel:'Painel'}[sample.origin ?? 'unknown']);
  const evidence = sample ? [
    valid ? check.automatic ? 'Verificação automática' : 'Uso do Eagle · origem confirmada' : origin, sample.http && 'HTTP '+sample.http, sample.ms != null && sample.ms+' ms',
    sample.dataAt && 'Dado '+stamp(sample.dataAt), sample.success && 'Sucesso '+stamp(sample.success),
    sample.failure && 'Falha '+stamp(sample.failure)+(sample.failureCode ? ' (HTTP '+sample.failureCode+')':''),
    valid && route?.origin==='cache' && route.observed>=check.observed && 'Última rota atendida pelo cache',
    check && !valid && 'Última confirmação da fonte '+stamp(check.observed),
    state==='unknown' && 'Sem evidência recente suficiente',
  ].filter(Boolean).join(' · ') : 'Nenhuma observação registrada para esta fonte.';
  return {state,evidence,last:sample?.observed,sample,method:valid ? (check.automatic ? 'Verificação automática' : 'Uso do Eagle') : origin};
}

// All three feeds must be healthy to show green. Deliveries cannot promote a provider.
function researchReading(read:(id:ProbeId)=>ReturnType<typeof reading>) {
  const feeds = [
    {label:'Resultados', ...read(researchSources.earnings)},
    {label:'Agenda', ...read(researchSources.economic)},
    {label:'Ratings', ...read(researchSources.ratings)},
  ];
  const first = feeds[0].state;
  const state:Health = feeds.every(feed=>feed.state===first) ? first : 'partial';
  const evidence = feeds.map(feed=>feed.label+' — '+healthLabel[feed.state]+' · '+feed.evidence).join(' | ');
  const last = Math.max(...feeds.map(feed=>feed.last ?? 0)) || undefined;
  return {state,evidence,last,feeds};
}

export function liveRows(samples:MonitorSample[], now:number) {
  const map = new Map(samples.map(item => [item.source+':'+item.panel,item]));
  const periods = checkMinutes(now);
  return sourceIds.map(id => {
    const [name,data,consumers] = catalog[id];
    const read = (key:ProbeId) => reading(key,map.get(key+':'),periods[key],now);
    const result = id==='fmpResearch' ? researchReading(read) : read(id);
    const links = consumers.map(panel => {
      const delivery = map.get(id+':'+panel);
      const full = APP_CATALOG.find(p => p.kind === panel)?.name ?? names[panel] ?? panel;
      return { name:names[panel] ?? panel, full, sample:delivery, ...panelReading(delivery,now) };
    });
    const search = normalize([name,data,...links.map(c=>c.name+' '+c.full)].join(' '));
    return { id, item:{name,data,...result}, links, search };
  });
}
export type MonitorRow = ReturnType<typeof liveRows>[number];
