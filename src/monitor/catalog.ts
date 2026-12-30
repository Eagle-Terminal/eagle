// IDs are the wire format too. Never send a symbol, a workspace ID or free text.
export const catalog = {
  stocks: ['Alpaca SIP', 'Preço e volume', ['chart','watchlist','screener','bubble-chart','heat-map','performance-chart','grotection','custom-index','seasonality','position-size-calculator','builder','strategy-results','fundamentals']],
  crypto: ['Alpaca Crypto', 'Preço e volume', ['chart','watchlist','screener','bubble-chart','heat-map','performance-chart','grotection','custom-index','seasonality','position-size-calculator','builder','strategy-results','fundamentals']],
  assets: ['Alpaca Assets', 'Catálogo de ativos', ['search']],
  news: ['Alpaca News', 'Notícias', ['news']],
  fmp: ['FMP', 'Fundamentos', ['fundamentals','screener','watchlist','chart','builder']],
  fmpResearch: ['FMP', 'Calendários e ratings', ['earnings-calendar','economic-calendar','upgrades-downgrades']],
  short: ['Massive', 'Short interest', ['fundamentals','screener','watchlist','chart','builder']],
  close: ['Massive', 'Fechamentos', ['market-breadth','top-movers','market-brief']],
  sec: ['SEC EDGAR', 'Demonstrativos', ['fundamentals','screener','watchlist','chart','builder']],
  cot: ['CFTC', 'Posicionamento', ['cot-positioning']],
  fed: ['Federal Reserve', 'Comunicados', ['news']],
  ecb: ['BCE', 'Comunicados', ['news']],
  bea: ['BEA', 'Agenda econômica', ['economic-calendar']],
  aaii: ['AAII', 'Sentimento semanal', ['aaii-sentiment']],
  fear: ['FearGreedFlow', 'Sentimento', ['fear-greed']],
  dex: ['GeckoTerminal', 'Transações DEX', ['dex-volume','on-chain-cvd','dex-rvol','whale-volume']],
  auth: ['Supabase Auth', 'Acesso', ['terminal']],
  storage: ['Supabase', 'Sincronização', ['workspace','team','journal','builder','library']],
} as const;
export type SourceId = keyof typeof catalog;
export const sourceIds = Object.keys(catalog) as SourceId[];
export const order = ['error', 'stale', 'partial', 'unknown', 'ok'] as const;
export type Health = typeof order[number];
export type Delivery = { source: SourceId; panel: string; state: Health };
// Two normal flush cycles and a margin for a slow or suspended tab.
export const MAX_DELIVERY_AGE_MS = 90_000;
// Includes textual metrics such as stage analysis, and zero prices/volumes.
export function usableQuoteValue(value:unknown) {
  return Number.isFinite(value) || typeof value==='string' && value.length<=256 && !!value.trim();
}
export function completeQuotes(row:Record<string,unknown>) {
  const values = Object.values(row);
  return values.length>0 && values.every(usableQuoteValue);
}
// Internal provider observations have independent leases. Browser deliveries still use fmpResearch.
export const researchSources = {earnings:'fmpEarnings', economic:'fmpEconomic', ratings:'fmpRatings'} as const;
export type ResearchSource = typeof researchSources[keyof typeof researchSources];
export type ProbeId = Exclude<SourceId,'fmpResearch'> | ResearchSource;
export type Sample = Omit<Delivery,'source'> & {
  source: SourceId | ResearchSource;
  observed: number; dataAt?: number; http?: number; ms?: number; origin?: 'cache'|'unknown'|'upstream'|'panel';
  success?: number; failure?: number; failureCode?: number;
  direct?: Omit<Sample, 'direct'|'source'|'panel'|'origin'> & {automatic:boolean; retryAt?:number};
};
export function validPair(source: string, panel: string) {
  return Object.hasOwn(catalog,source) && (catalog[source as SourceId][2] as readonly string[]).includes(panel);
}
export function worse(a: Health, b: Health): Health {
  return order.indexOf(a) <= order.indexOf(b) ? a : b;
}
