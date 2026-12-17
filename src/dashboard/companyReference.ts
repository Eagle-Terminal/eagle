import type { MarketData } from './marketData.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';

type CompanyReference = {
  feed: 'companies'; at: number;
  data: Record<string, { sector?: string; industry?: string; metrics: Record<string, number> }>;
};
export function validCompanyReference(value: unknown): value is CompanyReference {
  const feed = value as CompanyReference;
  if (!feed || feed.feed !== 'companies' || !Number.isFinite(feed.at) || !feed.data) return false;
  const rows = Object.entries(feed.data);
  return rows.length > 0 && rows.every(([symbol, row]) =>
    historySymbolFor(symbol) && row && (!row.sector || typeof row.sector === 'string') &&
    (!row.industry || typeof row.industry === 'string') && row.metrics && typeof row.metrics === 'object'
    && !Array.isArray(row.metrics) && Object.values(row.metrics).every(Number.isFinite));
}

/** Read-only projection. A custom classification or a locally entered metric takes precedence. */
export function applyCompanyReference(market: MarketData, feed?: CompanyReference, symbols?: readonly string[]): MarketData {
  if (!feed) return market;
  const companies = { ...market.companies };
  const watchMetrics = { ...market.watchMetrics };
  for (const ticker of symbols ?? Object.keys(feed.data)) {
    const row = feed.data[ticker];
    if (!row) continue;
    if (row.sector || row.industry) companies[ticker] = { sector: row.sector, industry: row.industry, ...companies[ticker] };
    watchMetrics[ticker] = { ...row.metrics, ...watchMetrics[ticker] };
  }
  return { ...market, companies, watchMetrics };
}
