import type { MarketData } from './marketData.ts';
import { terminalContextReply } from './aiTerminalContext.ts';
import { researchCache } from './researchCache.ts';
import { marketCloseBrief, validMarketClose } from './marketClose.ts';
import { validNewsItems } from './news.ts';
import { historyPilot, historySymbolFor } from '../chart/historyPilot.ts';
import { metricProfile } from '../metrics/useMetrics.ts';
import { financialResultsFromInputs } from '../metrics/reportedResults.ts';
import type { TerminalSection } from './aiTerminal.ts';

const amount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const read = (path: string) => researchCache.load(path, 60000).catch(() => undefined);

// No prompt, notes, holdings or workspace data are sent to a provider. Use the same public feeds as the panels.
export async function terminalResearch(data: MarketData, listIds: string[], metricsSymbol: string | undefined, question: string) {
  const symbol = metricsSymbol ?? data.symbol;
  const local = terminalContextReply(data, listIds, metricsSymbol);
  if (!historyPilot) return local;
  const sections: TerminalSection[] = [];
  const market = /market session|sector.*lead|market overview|mercado|setores/i.test(question);
  if (market) {
    const feed = await read('/api/market-close');
    const brief = data.marketBrief ?? (validMarketClose(feed) ? marketCloseBrief(feed) : undefined);
    if (brief) local.reply.push(...brief.summary);
    if (validMarketClose(feed)) {
      const bySector = new Map<string, number[]>();
      for (const [ticker, bars] of Object.entries(feed.bars)) {
        const name = data.companies?.[ticker]?.sector;
        if (!name || bars.length !== 2) continue;
        const changes = bySector.get(name) ?? [];
        changes.push((bars[1].close / bars[0].close - 1) * 100);
        bySector.set(name, changes);
      }
      const ranking = [...bySector].map(([label, changes]) => ({ label, value: changes.reduce((a,b) => a+b, 0) / changes.length }))
        .sort((a,b) => b.value - a.value);
      if (ranking.length) sections.push({ title: 'Equal-weight sector returns · ' + feed.date,
        rows: ranking.map(row => ({ label: row.label, value: amount.format(row.value) + '%' })) });
    }
    if (!brief) local.reply.push('Market close unavailable.');
  } else if (symbol && historySymbolFor(symbol)) {
    const metrics = data.watchMetrics?.[symbol] ?? {};
    const rows = Object.entries({ 'Last close': metrics.PRICE, 'Daily %': metrics.PCT_D, 'Week to date %': metrics.PCT_WTD,
      'SMA 200': metrics.MA200, 'ATR 14': metrics.ATR, 'EPS TTM': metrics.EPS, 'Market cap': metrics.MARKET_CAP })
      .flatMap(([label, value]) => Number.isFinite(value) ? [{ label, value: amount.format(value) }] : []);
    if (rows.length) sections.push({ title: symbol + ' · Market data', rows });
    if (/news|notícia|catalyst/i.test(question)) {
      const news = await read('/api/news?symbols=' + encodeURIComponent(symbol)) as { items?: unknown } | undefined;
      const items = validNewsItems(news?.items) ? news.items.filter(item => item.symbols.includes(symbol)).slice(0, 5) : [];
      if (items.length) sections.push({ title: symbol + ' · Recent coverage',
        rows: items.map(item => ({ label: (item.at.slice(0,10) + ' · ' + item.source).slice(0,150), value: item.title.slice(0,4000) })) });
      else local.reply.push('No verified headlines available for ' + symbol + '.');
    } else if (/earnings|fundamental|report|resultado|classifi|what does|empresa|balanço/i.test(question) || metricsSymbol) {
      const profile = await metricProfile(symbol);
      if (!/earnings|resultado|balanço/i.test(question) && typeof profile?.profile?.description === 'string' && profile.profile.description.trim()) {
        const description = profile.profile.description.trim();
        local.reply.push(description.length > 650 ? description.slice(0, 647) + '…' : description);
      }
      const quarter = data.financialResults?.[symbol]?.quarter?.find(row => !row.estimated)
        ?? (profile && financialResultsFromInputs(profile, new Date().toISOString().slice(0,10)).quarter[0]);
      const results = quarter && Object.entries({ 'Sales (B)': quarter.sales, 'Sales YoY %': quarter.salesChange,
        EPS: quarter.eps, 'EPS YoY %': quarter.epsChange }).flatMap(([label, value]) =>
          typeof value === 'number' && Number.isFinite(value) ? [{ label, value: amount.format(value) }] : []);
      if (quarter && results?.length) sections.push({ title: symbol + ' · ' + quarter.period, rows: results });
      else if (/earnings|resultado/i.test(question)) local.reply.push('No published quarterly results available for ' + symbol + '.');
    }
    if (metricsSymbol && sections.length)
      local.reply = local.reply.filter(line => !line.startsWith('No metrics are available for '));
  }
  if (!local.reply.length) local.reply.push('Available data from Eagle.');
  return { ...local, sections: [...local.sections ?? [], ...sections] };
}
