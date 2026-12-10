/**
 * Manchetes de demonstração enquanto não há um feed de verdade ligado. Elas são montadas
 * a partir dos papéis que estão em cena, para a watchlist escolhida sempre ter o que ler,
 * e a fonte é sempre genérica — nenhuma agência de verdade assina o que não escreveu.
 */
import type { NewsItem } from './news.ts';

/** Quando a pessoa pede o mercado todo e não tem watchlist nenhuma. */
export const NEWS_UNIVERSE = [
  'SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO',
  'JPM', 'XOM', 'UNH', 'LLY', 'V', 'COST', 'WMT', 'HD', 'AMD', 'NFLX',
];

const MACRO = [
  { title: 'CPI comes in a tenth below consensus', topic: 'Inflation', source: 'Release' },
  { title: 'Core goods keep deflating, services sticky', topic: 'Inflation', source: 'Desk note' },
  { title: 'Ten-year yield backs up 8bp after the auction', topic: 'Rates', source: 'Wire' },
  { title: 'Two-year leads the curve steeper for a third day', topic: 'Rates', source: 'Desk note' },
  { title: 'Payrolls beat, unemployment rate holds', topic: 'Jobs', source: 'Release' },
  { title: 'Jobless claims at the lowest in two months', topic: 'Jobs', source: 'Release' },
  { title: 'ISM services slips back under 50', topic: 'Growth', source: 'Release' },
  { title: 'Regional surveys point to softer capex plans', topic: 'Growth', source: 'Desk note' },
  { title: 'Minutes read as one more cut this year', topic: 'Policy', source: 'Filing' },
  { title: 'Two governors push back on an early move', topic: 'Policy', source: 'Wire' },
  { title: 'Crude gives back the week on supply talk', topic: 'Energy', source: 'Wire' },
  { title: 'Natural gas jumps on the cold forecast', topic: 'Energy', source: 'Wire' },
  { title: 'Dollar holds the range into the meeting', topic: 'FX', source: 'Desk note' },
  { title: 'Gold near the high as real yields slip', topic: 'Metals', source: 'Wire' },
  { title: 'Credit spreads tighten to the cycle lows', topic: 'Credit', source: 'Desk note' },
  { title: 'China PMI returns to expansion', topic: 'Global', source: 'Release' },
  { title: 'Breadth narrows while the index holds', topic: 'Market', source: 'Desk note' },
  { title: 'Reserves slide, repo stays calm', topic: 'Liquidity', source: 'Desk note' },
];

const COMPANY = [
  { title: '{S} beats on revenue and lifts the year', topic: 'Earnings', source: 'Release' },
  { title: '{S} guides the quarter below the street', topic: 'Guidance', source: 'Release' },
  { title: '{S} raised to Buy, target goes up', topic: 'Rating', source: 'Broker note' },
  { title: '{S} cut to Hold on valuation', topic: 'Rating', source: 'Broker note' },
  { title: '{S} announces a buyback', topic: 'Capital', source: 'Release' },
  { title: '{S} prices a secondary offering', topic: 'Capital', source: 'Filing' },
  { title: '{S} names a new chief financial officer', topic: 'People', source: 'Filing' },
  { title: '{S} wins a multi-year supply contract', topic: 'Business', source: 'Release' },
  { title: '{S} delays the product launch to next quarter', topic: 'Business', source: 'Wire' },
  { title: '{S} settles the patent case', topic: 'Legal', source: 'Filing' },
  { title: 'Insider buying reported at {S}', topic: 'Insider', source: 'Filing' },
  { title: '{S} joins a major index next month', topic: 'Index', source: 'Wire' },
];

/* Fundo e índice entram no macro, mas não têm balanço nem upgrade: ficam fora das empresas. */
const FUNDS = new Set(['SPY', 'QQQ', 'IWM', 'DIA', 'TLT', 'GLD', 'SLV', 'USO', 'HYG', 'LQD',
  'XLE', 'XLF', 'XLK', 'XLV', 'XLI', 'XLY', 'XLP', 'XLU', 'XLB', 'XLRE', 'XLC', 'VIX']);
const MAX_COMPANY_NAMES = 24;
const hash = (text: string) => [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);

/** As manchetes das duas pilhas para os papéis em cena, da mais nova para a mais velha. */
export function previewNews(symbols: string[] = [], now: Date = new Date()): NewsItem[] {
  const universe = symbols.length ? symbols : NEWS_UNIVERSE;
  const items: NewsItem[] = [];
  /* Cada pilha tem o seu relógio: as duas começam agora e vão andando para trás. */
  const clock = () => {
    let minutes = 6;
    return (position: number) => {
      minutes += 18 + (position * 37) % 190;
      return new Date(now.getTime() - minutes * 60000).toISOString();
    };
  };
  const macroAt = clock();
  const companyAt = clock();
  MACRO.forEach((story, position) => {
    const seed = hash(story.title);
    const tagged = [0, 1, 2].slice(0, 1 + seed % 3)
      .map(slot => universe[(seed + slot * 7) % universe.length]);
    items.push({
      id: `macro-${position}`, at: macroAt(position), feed: 'macro', topic: story.topic,
      title: story.title, source: story.source, symbols: [...new Set(tagged)],
    });
  });
  universe.filter(symbol => !FUNDS.has(symbol)).slice(0, MAX_COMPANY_NAMES).forEach((symbol, position) => {
    const seed = hash(symbol);
    for (let count = 0; count < 2; count++) {
      const story = COMPANY[(seed + count * 5) % COMPANY.length];
      items.push({
        id: `company-${symbol}-${count}`, at: companyAt(position * 2 + count), feed: 'companies',
        title: story.title.replace('{S}', symbol), source: story.source, topic: story.topic, symbols: [symbol],
      });
    }
  });
  return items.sort((first, second) => Date.parse(second.at) - Date.parse(first.at));
}
