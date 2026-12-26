import { checkMinutes } from './schedule.ts';
import { APP_CATALOG } from '../dashboard/catalog.ts';
import { catalog, researchSources, type ProbeId, sourceIds, order, worse, type Health, type Sample, type SourceId } from './catalog.ts';

export const healthLabel = { error:'Falha', stale:'Atrasada', partial:'Parcial', unknown:'A verificar', ok:'Operacional' };
export type Consumer = { name:string; state:Health; detail:string };
export function worst(items: readonly Consumer[]): Health {
  return items.length ? items.reduce<Health>((s,c) => worse(s,c.state),'ok') : 'unknown';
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
  const matches = (c:Consumer) => normalize(c.name).includes(query) || normalize(c.detail.split(' · ')[0]).includes(query);
  const sorted = query ? [...links.filter(matches),...links.filter(c => !matches(c))] : links;
  return {visible:expanded ? sorted : sorted.slice(0,limit), hidden:expanded ? [] : sorted.slice(limit)};
}

// Silence expires observations, never declares outages. Only apply the provider's
// data-age rules while classifying fresh responses, not on historical requests.
const minutes: Record<Sample['source'],number> = {
  stocks:10, crypto:10, news:15, assets:1440, fmp:1440, short:1440, sec:1440, fmpResearch:150, fmpEarnings:150, fmpEconomic:150, fmpRatings:150,
  close:60, dex:35, cot:120, fear:75, aaii:125, bea:125, fed:75, ecb:75, auth:10, storage:15,
};
export function stateOf(item: Sample | undefined, now:number):Health {
  if (!item || !order.includes(item.state) || item.observed > now + 60_000 ||
    now - item.observed > 60000 * (item.panel ? Math.min(minutes[item.source],65) : minutes[item.source])) return 'unknown';
  if (!item.panel && item.state === 'ok' && item.origin === 'cache') return 'partial';
  return item.state;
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
  return {state,evidence,last:sample?.observed};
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
  return {state,evidence,last};
}

export function liveRows(samples:Sample[], now:number) {
  const map = new Map(samples.map(item => [item.source+':'+item.panel,item]));
  const periods = checkMinutes(now);
  return sourceIds.map(id => {
    const [name,data,consumers] = catalog[id];
    const read = (key:ProbeId) => reading(key,map.get(key+':'),periods[key],now);
    const result = id==='fmpResearch' ? researchReading(read) : read(id);
    const links = consumers.map(panel => {
      const delivery = map.get(id+':'+panel);
      const full = APP_CATALOG.find(p => p.kind === panel)?.name ?? names[panel] ?? panel;
      return { name:names[panel] ?? panel, state:stateOf(delivery,now),
        detail:full+' · '+(delivery ? 'Último sinal '+stamp(delivery.observed)+' UTC' : 'Sem confirmação recente') };
    });
    const search = normalize([name,data,...links.map(c=>c.name+' '+c.detail.split(' · ')[0])].join(' '));
    return { id, item:{name,data,...result}, links, search };
  });
}
