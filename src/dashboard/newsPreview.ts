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

/* O mural de macro: manchete curta, como sai na agência. Nada de empresa aqui — dado,
   banco central, juro, commodity, câmbio e geopolítica. Só a prateleira Markets fala de
   papel, e é por isso que ela leva os nomes em cena junto. */
const MACRO: {
  title: string; group: string; region: string; impact: NewsImpact; source: string; topic: string;
}[] = [
  { title: 'US CPI M/M 0.3% VS 0.2% EXPECTED', group: 'data', region: 'US', impact: 'high', source: 'Release', topic: 'CPI' },
  { title: 'US CORE CPI Y/Y 2.9% VS 3.0% EXPECTED', group: 'data', region: 'US', impact: 'high', source: 'Release', topic: 'CPI' },
  { title: 'US NONFARM PAYROLLS 189K VS 170K EXPECTED', group: 'data', region: 'US', impact: 'high', source: 'Release', topic: 'Payrolls' },
  { title: 'US UNEMPLOYMENT RATE 4.2%, UNCHANGED', group: 'data', region: 'US', impact: 'medium', source: 'Release', topic: 'Payrolls' },
  { title: 'US INITIAL JOBLESS CLAIMS 214K VS 225K EXPECTED', group: 'data', region: 'US', impact: 'medium', source: 'Release', topic: 'Claims' },
  { title: 'US ISM SERVICES 49.6 VS 51.2 EXPECTED', group: 'data', region: 'US', impact: 'high', source: 'Release', topic: 'ISM' },
  { title: 'US RETAIL SALES M/M 0.1%, CONTROL GROUP 0.4%', group: 'data', region: 'US', impact: 'medium', source: 'Release', topic: 'Retail' },
  { title: 'EURO ZONE FLASH COMPOSITE PMI 51.4 VS 50.9 EXPECTED', group: 'data', region: 'EU', impact: 'medium', source: 'Release', topic: 'PMI' },
  { title: 'UK GDP M/M 0.0% VS 0.1% EXPECTED', group: 'data', region: 'UK', impact: 'medium', source: 'Release', topic: 'GDP' },
  { title: 'CHINA CAIXIN SERVICES PMI 52.3 VS 51.6 EXPECTED', group: 'data', region: 'CN', impact: 'medium', source: 'Release', topic: 'PMI' },
  { title: "FED'S WILLIAMS: POLICY IS WELL POSITIONED FOR BOTH RISKS", group: 'central-banks', region: 'US', impact: 'medium', source: 'Speech', topic: 'Fed' },
  { title: 'FED MINUTES: MOST SAW ROOM FOR ONE MORE CUT THIS YEAR', group: 'central-banks', region: 'US', impact: 'high', source: 'Minutes', topic: 'Fed' },
  { title: 'TWO FED GOVERNORS PUSH BACK ON AN EARLY MOVE', group: 'central-banks', region: 'US', impact: 'medium', source: 'Wire', topic: 'Fed' },
  { title: 'ECB SOURCES: DECEMBER MOVE NOT A DONE DEAL', group: 'central-banks', region: 'EU', impact: 'high', source: 'Sources', topic: 'ECB' },
  { title: 'BOJ TO WATCH WAGE TALKS BEFORE THE NEXT STEP - REPORT', group: 'central-banks', region: 'JP', impact: 'medium', source: 'Report', topic: 'BOJ' },
  { title: 'US 10-YEAR YIELD UP 8 BPS TO 4.21% AFTER THE AUCTION', group: 'rates', region: 'US', impact: 'medium', source: 'Wire', topic: 'Yields' },
  { title: 'US 30-YEAR AUCTION TAILS 1.2 BPS, BID-TO-COVER 2.31', group: 'rates', region: 'US', impact: 'medium', source: 'Release', topic: 'Auction' },
  { title: '2S10S STEEPENS TO +38 BPS, WIDEST SINCE AUGUST', group: 'rates', region: 'US', impact: 'low', source: 'Desk note', topic: 'Curve' },
  { title: 'BUND YIELD SLIPS 4 BPS AS PERIPHERY SPREADS HOLD', group: 'rates', region: 'EU', impact: 'low', source: 'Desk note', topic: 'Yields' },
  { title: 'WTI CRUDE DOWN 2.1% ON SUPPLY TALK', group: 'commodities', region: 'Global', impact: 'medium', source: 'Wire', topic: 'Crude' },
  { title: 'OPEC+ DELEGATE: NO CHANGE TO THE OUTPUT PLAN THIS MEETING', group: 'commodities', region: 'Global', impact: 'high', source: 'Sources', topic: 'OPEC' },
  { title: 'EIA CRUDE INVENTORIES -3.1M VS -1.4M EXPECTED', group: 'commodities', region: 'US', impact: 'medium', source: 'Release', topic: 'Inventories' },
  { title: 'GOLD HOLDS NEAR THE RECORD AS REAL YIELDS SLIP', group: 'commodities', region: 'Global', impact: 'low', source: 'Wire', topic: 'Gold' },
  { title: 'NATURAL GAS JUMPS 4% ON THE COLD FORECAST', group: 'commodities', region: 'US', impact: 'low', source: 'Wire', topic: 'Gas' },
  { title: 'DOLLAR INDEX HOLDS 104 AHEAD OF THE MEETING', group: 'fx', region: 'Global', impact: 'low', source: 'Desk note', topic: 'DXY' },
  { title: 'USD/JPY BACK ABOVE 152, INTERVENTION TALK PICKS UP', group: 'fx', region: 'JP', impact: 'medium', source: 'Wire', topic: 'JPY' },
  { title: 'EUR/USD AT THE SESSION HIGH AFTER THE PMI BEAT', group: 'fx', region: 'EU', impact: 'low', source: 'Wire', topic: 'EUR' },
  { title: 'TARIFF HEADLINE RISK RETURNS AS TALKS STALL - REPORT', group: 'geopolitics', region: 'Global', impact: 'high', source: 'Report', topic: 'Trade' },
  { title: 'SHIPPING RATES JUMP ON ROUTE DIVERSIONS', group: 'geopolitics', region: 'Global', impact: 'medium', source: 'Wire', topic: 'Shipping' },
  { title: 'BREADTH NARROWS: 42% OF THE INDEX ABOVE THE 50-DAY', group: 'markets', region: 'US', impact: 'low', source: 'Desk note', topic: 'Breadth' },
  { title: 'CREDIT SPREADS TIGHTEN TO THE LOWS OF THE CYCLE', group: 'markets', region: 'Global', impact: 'low', source: 'Desk note', topic: 'Credit' },
  { title: 'FLOWS: EQUITY FUNDS SEE A SECOND WEEK OF INFLOWS', group: 'markets', region: 'Global', impact: 'low', source: 'Report', topic: 'Flows' },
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
    return (position: number, seconds = 0) => {
      minutes += 18 + (position * 37) % 190;
      return new Date(now.getTime() - minutes * 60000 - (seconds % 60) * 1000).toISOString();
    };
  };
  const macroAt = clock();
  const companyAt = clock();
  MACRO.forEach((story, position) => {
    const seed = hash(story.title);
    /* Só a prateleira Markets fala de papel; o resto do mural não tem empresa nenhuma. */
    const tagged = story.group === 'markets'
      ? [...new Set([0, 1].map(slot => universe[(seed + slot * 7) % universe.length]))] : [];
    items.push({
      id: `macro-${position}`, at: macroAt(position, seed), feed: 'macro', title: story.title,
      source: story.source, symbols: tagged, group: story.group, region: story.region,
      impact: story.impact, topic: story.topic,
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
