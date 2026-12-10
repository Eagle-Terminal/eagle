/**
 * Manchetes de demonstração enquanto não há um feed de verdade ligado. Elas são montadas
 * a partir dos papéis que estão em cena, para a watchlist escolhida sempre ter o que ler,
 * e a fonte é sempre genérica — nenhuma agência de verdade assina o que não escreveu.
 */
import type { NewsImpact, NewsItem } from './news.ts';

/** Quando a pessoa pede o mercado todo e não tem watchlist nenhuma. */
export const NEWS_UNIVERSE = [
  'SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO',
  'JPM', 'XOM', 'UNH', 'LLY', 'V', 'COST', 'WMT', 'HD', 'AMD', 'NFLX',
];

/* O mural de macro: notícia mesmo, do jeito que sai na agência — o que o banco central
   disse, o que o governo fez, o que o petróleo e o dólar fizeram e por quê. Quem quer o
   número do dado com a expectativa tem o Economic Calendar; aqui é manchete. Nada de
   empresa: só a prateleira Markets fala de papel, e é por isso que ela leva os nomes
   em cena junto. */
const MACRO: {
  title: string; group: string; region: string; impact: NewsImpact; source: string; topic: string;
}[] = [
  { title: 'FED SIGNALS IT CAN WAIT AS INFLATION COOLS', group: 'central-banks', region: 'US', impact: 'high', source: 'Wire', topic: 'Fed' },
  { title: 'FED MINUTES SHOW MOST OFFICIALS SEE ROOM FOR ONE MORE CUT', group: 'central-banks', region: 'US', impact: 'high', source: 'Minutes', topic: 'Fed' },
  { title: 'TWO FED GOVERNORS PUSH BACK ON AN EARLY MOVE', group: 'central-banks', region: 'US', impact: 'medium', source: 'Wire', topic: 'Fed' },
  { title: 'ECB SOURCES SAY A DECEMBER MOVE IS NOT A DONE DEAL', group: 'central-banks', region: 'EU', impact: 'high', source: 'Sources', topic: 'ECB' },
  { title: 'BOJ OFFICIAL HINTS AT A HIKE IF THE WAGE TALKS HOLD UP', group: 'central-banks', region: 'JP', impact: 'medium', source: 'Report', topic: 'BOJ' },
  { title: 'BANK OF ENGLAND SPLITS THREE WAYS ON THE NEXT STEP', group: 'central-banks', region: 'UK', impact: 'medium', source: 'Wire', topic: 'BOE' },
  { title: 'JOBS REPORT RUNS HOT AND TRADERS PUSH THE CUT TO MARCH', group: 'economy', region: 'US', impact: 'high', source: 'Wire', topic: 'Jobs' },
  { title: 'INFLATION COOLS A THIRD MONTH AS SHELTER FINALLY GIVES', group: 'economy', region: 'US', impact: 'high', source: 'Wire', topic: 'Inflation' },
  { title: 'SERVICES CONTRACT FOR THE FIRST TIME SINCE 2023', group: 'economy', region: 'US', impact: 'high', source: 'Wire', topic: 'Growth' },
  { title: 'CONSUMER KEEPS SPENDING BUT LEANS HARDER ON CREDIT', group: 'economy', region: 'US', impact: 'medium', source: 'Report', topic: 'Consumer' },
  { title: 'EURO ZONE SCRAPES A RECOVERY AS GERMANY STABILISES', group: 'economy', region: 'EU', impact: 'medium', source: 'Wire', topic: 'Growth' },
  { title: 'CHINA ROLLS OUT FRESH SUPPORT FOR THE PROPERTY SECTOR', group: 'economy', region: 'CN', impact: 'high', source: 'Wire', topic: 'Stimulus' },
  { title: 'UK ECONOMY STALLS AHEAD OF THE BUDGET', group: 'economy', region: 'UK', impact: 'medium', source: 'Wire', topic: 'Growth' },
  { title: 'TREASURY SELLOFF DEEPENS AFTER A WEAK LONG BOND AUCTION', group: 'rates', region: 'US', impact: 'high', source: 'Wire', topic: 'Treasuries' },
  { title: 'TRADERS NOW PRICE TWO CUTS NEXT YEAR, DOWN FROM THREE', group: 'rates', region: 'US', impact: 'medium', source: 'Desk note', topic: 'Pricing' },
  { title: 'THE CURVE STEEPENS TO THE WIDEST SINCE AUGUST', group: 'rates', region: 'US', impact: 'low', source: 'Desk note', topic: 'Curve' },
  { title: 'ITALY HOLDS NEAR THE TIGHTS DESPITE THE BUDGET ROW', group: 'rates', region: 'EU', impact: 'low', source: 'Desk note', topic: 'Spreads' },
  { title: 'OPEC+ KEEPS OUTPUT STEADY AND CRUDE GIVES BACK THE WEEK', group: 'commodities', region: 'Global', impact: 'high', source: 'Wire', topic: 'Crude' },
  { title: 'GOLD HITS A RECORD AS CENTRAL BANKS KEEP BUYING', group: 'commodities', region: 'Global', impact: 'high', source: 'Wire', topic: 'Gold' },
  { title: 'DIESEL CRACKS BLOW OUT ON REFINERY OUTAGES', group: 'commodities', region: 'US', impact: 'medium', source: 'Wire', topic: 'Refining' },
  { title: 'A COLD SNAP FORECAST LIFTS GAS FOR A FOURTH DAY', group: 'commodities', region: 'US', impact: 'low', source: 'Wire', topic: 'Gas' },
  { title: 'DOLLAR SLIDES TO A THREE-MONTH LOW ON RATE BETS', group: 'fx', region: 'Global', impact: 'high', source: 'Wire', topic: 'Dollar' },
  { title: 'TOKYO WARNS ON THE YEN AGAIN AS 152 GIVES WAY', group: 'fx', region: 'JP', impact: 'medium', source: 'Wire', topic: 'Yen' },
  { title: 'THE EURO CATCHES A BID AFTER THE COALITION DEAL', group: 'fx', region: 'EU', impact: 'low', source: 'Wire', topic: 'Euro' },
  { title: 'WASHINGTON READIES NEW TARIFFS AS THE TALKS STALL', group: 'geopolitics', region: 'Global', impact: 'high', source: 'Report', topic: 'Trade' },
  { title: 'RED SEA DIVERSIONS PUSH SHIPPING RATES UP AGAIN', group: 'geopolitics', region: 'Global', impact: 'medium', source: 'Wire', topic: 'Shipping' },
  { title: 'A NEW SANCTIONS PACKAGE WOULD HIT THE SHADOW FLEET', group: 'geopolitics', region: 'EU', impact: 'medium', source: 'Sources', topic: 'Sanctions' },
  { title: 'BREADTH NARROWS AS THE INDEX GRINDS TO A NEW HIGH', group: 'markets', region: 'US', impact: 'low', source: 'Desk note', topic: 'Breadth' },
  { title: 'CREDIT SPREADS TIGHTEN TO THE LOWS OF THE CYCLE', group: 'markets', region: 'Global', impact: 'low', source: 'Desk note', topic: 'Credit' },
  { title: 'EQUITY FUNDS TAKE A SECOND STRAIGHT WEEK OF INFLOWS', group: 'markets', region: 'Global', impact: 'low', source: 'Report', topic: 'Flows' },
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
  /* Cada pilha tem a sua fila de horários, de agora para trás, e cada manchete pega uma
     fora de ordem — senão o mural sairia arrumado por prateleira e por papel. */
  const queue = (count: number, salt: number) => {
    let minutes = 6;
    const times = Array.from({ length: count }, (_, slot) => (minutes += 18 + (slot * 37) % 190));
    const order = Array.from({ length: count }, (_, slot) => slot)
      .sort((first, second) => (first * 37 + salt) % 101 - (second * 37 + salt) % 101);
    return (position: number, seconds = 0) =>
      new Date(now.getTime() - times[order[position]] * 60000 - (seconds % 60) * 1000).toISOString();
  };
  const macroAt = queue(MACRO.length, 13);
  MACRO.forEach((story, position) => {
    const seed = hash(story.title);
    /* A manchete não fala de empresa, mas sabe em quem ela bate: é assim que a watchlist
       recorta o mural sem sujar a linha com ticker. */
    const tagged = [...new Set([0, 1, 2].slice(0, 1 + seed % 3)
      .map(step => universe[(seed + step * 7) % universe.length]))];
    items.push({
      id: `macro-${position}`, at: macroAt(position, seed), feed: 'macro', title: story.title,
      source: story.source, symbols: tagged, group: story.group, region: story.region,
      impact: story.impact, topic: story.topic,
    });
  });
  const names = universe.filter(symbol => !FUNDS.has(symbol)).slice(0, MAX_COMPANY_NAMES);
  const companyAt = queue(names.length * 2, 29);
  names.forEach((symbol, position) => {
    const seed = hash(symbol);
    for (let count = 0; count < 2; count++) {
      const story = COMPANY[(seed + count * 5) % COMPANY.length];
      items.push({
        id: `company-${symbol}-${count}`, feed: 'companies',
        at: companyAt(count * names.length + position, seed + count),
        title: story.title.replace('{S}', symbol), source: story.source, topic: story.topic, symbols: [symbol],
      });
    }
  });
  return items.sort((first, second) => Date.parse(second.at) - Date.parse(first.at));
}
