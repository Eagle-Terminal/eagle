import type { TerminalTurn } from './aiTerminal.ts';
import { watchSymbolsFor } from './marketData.ts';
import type { MarketData } from './marketData.ts';

export function terminalDemoReply(data: MarketData, listIds: string[]): Pick<TerminalTurn, 'reply' | 'context' | 'symbols'> {
  const lists = data.lists.filter(list => listIds.includes(list.id));
  const symbols = new Set<string>();
  const reply: string[] = [];
  if (data.symbol) {
    symbols.add(data.symbol);
    const company = data.companies?.[data.symbol];
    const fields = [company?.sector, company?.industry, company?.theme].filter(Boolean);
    reply.push(fields.length ? `${data.symbol} is selected. Eagle classification: ${fields.join(' · ')}.` : `${data.symbol} is selected in Eagle.`);
  }
  for (const list of lists) {
    const members = watchSymbolsFor(data, { kind: 'list', id: list.id });
    members.forEach(symbol => symbols.add(symbol));
    reply.push(members.length ? `${list.name} contains ${members.length} ${members.length === 1 ? 'symbol' : 'symbols'}.` : `${list.name} is empty.`);
  }
  if (!reply.length) reply.push('Select a symbol or attach a watchlist to include its context in the conversation.');
  return { reply, context: lists.map(list => list.name), symbols: Array.from(symbols) };
}
