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
  // Shared daily history refreshes every 15 min. Allow time for the response,
  // one scheduled batch and a retry. Chart and on-demand readers keep their own lease.
  if ((item.source==='stocks' || item.source==='crypto') && dailyPrices.has(item.panel)) return 18;
  return item.panel ? Math.min(minutes[item.source],65) : minutes[item.source];
}
const dailyPrices = new Set(['watchlist','screener','bubble-chart','heat-map','performance-chart','grotection',
  'custom-index','position-size-calculator','builder']);
export function stateOf(item: Sample | undefined, now:number):Health {
  if (!item || !order.includes(item.state) || !Number.isSafeInteger(item.observed) || item.observed <= 0 || item.observed > now + 60_000 ||
    now - item.observed > 60000 * signalMinutes(item)) return 'unknown';
  if (!item.panel && item.state === 'ok' && item.origin !== 'upstream') return item.origin === 'cache' ? 'partial' : 'unknown';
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
  // A change of session may shorten a lease, never resurrect an expired one.
  function recent(at:number) {
    if (!Number.isSafeInteger(at) || at <= 0 || at > now + 60_000) return false;
    const window = id==='stocks' ? Math.min(period,checkMinutes(at).stocks) : period;
    return now - at <= (window + 3) * 60_000;
  }
  const retryAt = check?.state==='error' && check.http===429 && check.retryAt && check.retryAt>now &&
    check.retryAt<=check.observed+86400000 && check.observed<=now ? check.retryAt : undefined;
  const valid = check && (recent(check.observed) || retryAt !== undefined);
  const sample: Sample | undefined = valid ? {source:id,panel:'',origin:'upstream',...check} : route;
  // Older deployments can return an upstream route without a separate probe.
  // Once superseded, it must never replace a newer expired probe.
  const obsolete = route?.origin==='upstream' && (!recent(route.observed) || !!check && route.observed<=check.observed);
  const recentRoute = valid && route && route.observed >= check.observed && route.origin!=='upstream' &&
    stateOf(route,now)!=='unknown' ? route : undefined;
  // A probe of one instrument cannot certify a later degraded live batch.
  // A cache fallback is independent of the reachability of the provider.
  const degraded = valid && check.state==='ok' && (id==='stocks'||id==='crypto') && recentRoute?.origin==='unknown' &&
    (recentRoute.state==='partial'||recentRoute.state==='stale'||recentRoute.state==='error');
  const state:Health = degraded ? 'partial' : valid ? check.state : obsolete ? 'unknown' : stateOf(sample,now);
  const routeNote = recentRoute ? (recentRoute.origin==='cache' ? 'Cache' : 'Rota do Eagle')+' · '+healthLabel[recentRoute.state] : undefined;
  const origin = sample && ({cache:'Cache',upstream:'Origem',unknown:'Rota do Eagle',panel:'Painel'}[sample.origin ?? 'unknown']);
  const evidence = sample ? [
    valid ? check.automatic ? 'Verificação automática' : 'Uso do Eagle · origem confirmada' : origin, sample.http && 'HTTP '+sample.http, sample.ms != null && sample.ms+' ms',
    sample.dataAt && 'Dado '+stamp(sample.dataAt), sample.success && 'Sucesso '+stamp(sample.success),
    sample.failure && 'Falha '+stamp(sample.failure)+(sample.failureCode ? ' (HTTP '+sample.failureCode+')':''),
    routeNote, retryAt && 'Nova tentativa a partir de '+stamp(retryAt)+' UTC',
    check && !valid && 'Última confirmação da fonte '+stamp(check.observed),
    state==='unknown' && 'Sem evidência recente suficiente',
  ].filter(Boolean).join(' · ') : 'Nenhuma observação registrada para esta fonte.';
  return {state,evidence,last:sample?.observed,sample,routeNote,retryAt,method:valid ? (check.automatic ? 'Verificação automática' : 'Uso do Eagle') : origin};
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
