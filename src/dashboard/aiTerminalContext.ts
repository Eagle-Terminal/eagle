import type { TerminalSection, TerminalTurn } from './aiTerminal.ts';
import { marketCompanies, validTicker, watchSymbolsFor } from './marketData.ts';
import type { MarketData } from './marketData.ts';

export function terminalMetricSymbols(data: MarketData) {
  const available = [...Object.keys(data.fundamentals ?? {}), ...Object.keys(marketCompanies(data)),
    ...data.lists.flatMap(list => list.symbols)].filter(validTicker).sort();
  return [...new Set([...(data.symbol ? [data.symbol] : []), ...available])];
}

export function terminalContextReply(data: MarketData, listIds: string[], metricsSymbol?: string):
Pick<TerminalTurn, 'reply' | 'context' | 'symbols' | 'sections'> {
  const lists = data.lists.filter(list => listIds.includes(list.id));
  const symbol = data.symbol;
  const listed = new Set<string>();
  const reply: string[] = [];
  const sections: TerminalSection[] = [];
  const context = lists.map(list => list.name);

  if (symbol) {
    const company = marketCompanies(data)[symbol];
    reply.push(`${symbol} is the active symbol in Eagle.`);
    const rows = [
      { label: 'Sector', value: company?.sector },
      { label: 'Industry', value: company?.industry },
      { label: 'Theme', value: company?.theme },
    ].flatMap(({ label, value }) => value?.trim() ? [{ label, value }] : []);
    if (rows.length) sections.push({ title: 'Company profile', rows });
  }

  for (const list of lists) {
    const members = watchSymbolsFor(data, { kind: 'list', id: list.id });
    members.forEach(ticker => listed.add(ticker));
    reply.push(members.length ? `${list.name} contains ${members.length} ${members.length === 1 ? 'symbol' : 'symbols'}.` : `${list.name} is empty.`);
  }

  const sectors = new Map<string, number>();
  for (const ticker of listed) {
    const sector = marketCompanies(data)[ticker]?.sector?.trim();
    if (sector) sectors.set(sector, (sectors.get(sector) ?? 0) + 1);
  }
  if (sectors.size) sections.push({
    title: 'Sectors in attached lists',
    rows: [...sectors].sort(([name, count], [otherName, otherCount]) =>
      otherCount - count || name.localeCompare(otherName)).map(([label, count]) => ({ label, value: String(count) })),
  });

  if (metricsSymbol && validTicker(metricsSymbol)) {
    const label = 'Metrics · ' + metricsSymbol;
    context.push(label);
    const rows = Object.entries(data.fundamentals?.[metricsSymbol] ?? {}).map(([label, value]) => ({ label, value: String(value).trim() }))
      .filter(row => row.value && row.value !== '—');
    if (rows.length) sections.push({ title: label, rows });
    else reply.push(`No metrics are available for ${metricsSymbol} in this workspace.`);
  }
  if (!reply.length) reply.push(sections.length ? 'Metrics available in Eagle.' :
    'Select a symbol or attach a watchlist to include its context in the conversation.');
  const symbols = [...new Set([symbol, ...listed, metricsSymbol].filter((ticker): ticker is string => !!ticker && validTicker(ticker)))];
  return { reply, context, sections, symbols };
}
