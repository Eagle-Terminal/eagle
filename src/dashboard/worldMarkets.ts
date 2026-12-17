/**
 * As praças do mapa-múndi: que país tem bolsa, que índice cada um tem, e como a
 * variação do dia vira cor. O país é identificado pelo ISO numérico, que é o mesmo
 * do contorno em worldShapes, para o mapa e a tabela nunca saírem de sincronia.
 */
export type MarketIndex = { symbol: string; name: string };

export const WORLD_REGIONS = ['Americas', 'Europe', 'Asia', 'Middle East & Africa', 'Oceania'] as const;
export type WorldRegion = typeof WORLD_REGIONS[number];

export type MarketCountry = {
  /** ISO 3166-1 numérico, o mesmo do contorno. */
  id: number;
  code: string;
  name: string;
  region: WorldRegion;
  /** O primeiro é o índice de referência: é ele que dá a cor do país. */
  indexes: MarketIndex[];
};

const index = (symbol: string, name: string): MarketIndex => ({ symbol, name });

export const WORLD_MARKETS: MarketCountry[] = [
  { id: 840, code: 'US', name: 'United States', region: 'Americas', indexes: [
    index('SPX', 'S&P 500'), index('NDX', 'Nasdaq 100'), index('DJI', 'Dow Jones'), index('RUT', 'Russell 2000')] },
  { id: 124, code: 'CA', name: 'Canada', region: 'Americas', indexes: [
    index('TSX', 'S&P/TSX Composite'), index('TX60', 'S&P/TSX 60')] },
  { id: 76, code: 'BR', name: 'Brazil', region: 'Americas', indexes: [
    index('IBOV', 'Ibovespa'), index('IBXX', 'IBrX 100'), index('SMLL', 'Small Cap')] },
  { id: 484, code: 'MX', name: 'Mexico', region: 'Americas', indexes: [index('IPC', 'S&P/BMV IPC')] },
  { id: 32, code: 'AR', name: 'Argentina', region: 'Americas', indexes: [index('MERV', 'S&P Merval')] },
  { id: 152, code: 'CL', name: 'Chile', region: 'Americas', indexes: [index('IPSA', 'MSCI IPSA')] },
  { id: 170, code: 'CO', name: 'Colombia', region: 'Americas', indexes: [index('COLCAP', 'MSCI COLCAP')] },
  { id: 604, code: 'PE', name: 'Peru', region: 'Americas', indexes: [index('SPBLPGPT', 'MSCI NUAM Peru General')] },
  { id: 826, code: 'GB', name: 'United Kingdom', region: 'Europe', indexes: [
    index('UKX', 'FTSE 100'), index('MCX', 'FTSE 250')] },
  { id: 276, code: 'DE', name: 'Germany', region: 'Europe', indexes: [
    index('DAX', 'DAX'), index('MDAX', 'MDAX'), index('SDAX', 'SDAX')] },
  { id: 250, code: 'FR', name: 'France', region: 'Europe', indexes: [index('CAC', 'CAC 40'), index('SBF120', 'SBF 120')] },
  { id: 380, code: 'IT', name: 'Italy', region: 'Europe', indexes: [index('FTSEMIB', 'FTSE MIB')] },
  { id: 724, code: 'ES', name: 'Spain', region: 'Europe', indexes: [index('IBEX', 'IBEX 35')] },
  { id: 528, code: 'NL', name: 'Netherlands', region: 'Europe', indexes: [index('AEX', 'AEX')] },
  { id: 756, code: 'CH', name: 'Switzerland', region: 'Europe', indexes: [index('SMI', 'SMI'), index('SPI', 'SPI')] },
  { id: 752, code: 'SE', name: 'Sweden', region: 'Europe', indexes: [index('OMXS30', 'OMX Stockholm 30')] },
  { id: 578, code: 'NO', name: 'Norway', region: 'Europe', indexes: [index('OBX', 'OBX')] },
  { id: 208, code: 'DK', name: 'Denmark', region: 'Europe', indexes: [index('OMXC25', 'OMX Copenhagen 25')] },
  { id: 246, code: 'FI', name: 'Finland', region: 'Europe', indexes: [index('OMXH25', 'OMX Helsinki 25')] },
  { id: 56, code: 'BE', name: 'Belgium', region: 'Europe', indexes: [index('BEL20', 'BEL 20')] },
  { id: 40, code: 'AT', name: 'Austria', region: 'Europe', indexes: [index('ATX', 'ATX')] },
  { id: 372, code: 'IE', name: 'Ireland', region: 'Europe', indexes: [index('ISEQ', 'ISEQ 20')] },
  { id: 620, code: 'PT', name: 'Portugal', region: 'Europe', indexes: [index('PSI', 'PSI')] },
  { id: 300, code: 'GR', name: 'Greece', region: 'Europe', indexes: [index('ASE', 'Athex Composite')] },
  { id: 616, code: 'PL', name: 'Poland', region: 'Europe', indexes: [index('WIG20', 'WIG20')] },
  { id: 203, code: 'CZ', name: 'Czechia', region: 'Europe', indexes: [index('PX', 'PX')] },
  { id: 348, code: 'HU', name: 'Hungary', region: 'Europe', indexes: [index('BUX', 'BUX')] },
  { id: 792, code: 'TR', name: 'Turkey', region: 'Europe', indexes: [index('XU100', 'BIST 100')] },
  { id: 643, code: 'RU', name: 'Russia', region: 'Europe', indexes: [index('IMOEX', 'MOEX Russia'), index('RTSI', 'RTS')] },
  { id: 392, code: 'JP', name: 'Japan', region: 'Asia', indexes: [
    index('NKY', 'Nikkei 225'), index('TPX', 'TOPIX')] },
  { id: 156, code: 'CN', name: 'China', region: 'Asia', indexes: [
    index('SHCOMP', 'Shanghai Composite'), index('CSI300', 'CSI 300'), index('SZCOMP', 'Shenzhen Component')] },
  { id: 344, code: 'HK', name: 'Hong Kong', region: 'Asia', indexes: [
    index('HSI', 'Hang Seng'), index('HSCEI', 'Hang Seng China Enterprises')] },
  { id: 158, code: 'TW', name: 'Taiwan', region: 'Asia', indexes: [index('TWSE', 'TAIEX')] },
  { id: 410, code: 'KR', name: 'South Korea', region: 'Asia', indexes: [
    index('KOSPI', 'KOSPI'), index('KOSDAQ', 'KOSDAQ')] },
  { id: 356, code: 'IN', name: 'India', region: 'Asia', indexes: [
    index('NIFTY', 'Nifty 50'), index('SENSEX', 'BSE Sensex')] },
  { id: 702, code: 'SG', name: 'Singapore', region: 'Asia', indexes: [index('STI', 'Straits Times')] },
  { id: 458, code: 'MY', name: 'Malaysia', region: 'Asia', indexes: [index('KLCI', 'FTSE Bursa Malaysia KLCI')] },
  { id: 360, code: 'ID', name: 'Indonesia', region: 'Asia', indexes: [index('JCI', 'IDX Composite')] },
  { id: 764, code: 'TH', name: 'Thailand', region: 'Asia', indexes: [index('SET', 'SET')] },
  { id: 608, code: 'PH', name: 'Philippines', region: 'Asia', indexes: [index('PSEI', 'PSEi')] },
  { id: 704, code: 'VN', name: 'Vietnam', region: 'Asia', indexes: [index('VNINDEX', 'VN-Index')] },
  { id: 586, code: 'PK', name: 'Pakistan', region: 'Asia', indexes: [index('KSE100', 'KSE 100')] },
  { id: 376, code: 'IL', name: 'Israel', region: 'Middle East & Africa', indexes: [index('TA35', 'TA-35')] },
  { id: 682, code: 'SA', name: 'Saudi Arabia', region: 'Middle East & Africa', indexes: [index('TASI', 'Tadawul All Share')] },
  { id: 784, code: 'AE', name: 'United Arab Emirates', region: 'Middle East & Africa', indexes: [
    index('ADXGI', 'FTSE ADX General'), index('DFMGI', 'DFM General')] },
  { id: 634, code: 'QA', name: 'Qatar', region: 'Middle East & Africa', indexes: [index('QSI', 'QE Index')] },
  { id: 414, code: 'KW', name: 'Kuwait', region: 'Middle East & Africa', indexes: [index('BKP', 'Boursa Kuwait All Share')] },
  { id: 710, code: 'ZA', name: 'South Africa', region: 'Middle East & Africa', indexes: [
    index('TOP40', 'FTSE/JSE Top 40'), index('JALSH', 'FTSE/JSE All Share')] },
  { id: 818, code: 'EG', name: 'Egypt', region: 'Middle East & Africa', indexes: [index('EGX30', 'EGX 30')] },
  { id: 566, code: 'NG', name: 'Nigeria', region: 'Middle East & Africa', indexes: [index('NGX30', 'NGX 30')] },
  { id: 504, code: 'MA', name: 'Morocco', region: 'Middle East & Africa', indexes: [index('MASI', 'MASI')] },
  { id: 36, code: 'AU', name: 'Australia', region: 'Oceania', indexes: [
    index('AS51', 'S&P/ASX 200'), index('AS30', 'S&P/ASX 300')] },
  { id: 554, code: 'NZ', name: 'New Zealand', region: 'Oceania', indexes: [index('NZ50', 'S&P/NZX 50')] },
];

export const marketCountryOf = (id: number) => WORLD_MARKETS.find(country => country.id === id);

/** A variação de um índice na janela escolhida, em por cento. */
export type IndexQuote = MarketIndex & { change: number; time?: number };
/** O país na janela escolhida: a cor sai do índice de referência, o primeiro da lista. */
export type CountryQuote = { id: number; change: number; indexes: IndexQuote[] };

export const WORLD_RANGES = ['1D', '1W', '1M', 'YTD'] as const;
export type WorldRange = typeof WORLD_RANGES[number];

type WorldFeed = {
  feed: 'world'; at: number;
  data: Record<string, { time: number } & Partial<Record<WorldRange, number>>>;
};
export function validWorldFeed(value: unknown): value is WorldFeed {
  const feed = value as WorldFeed;
  return !!feed && feed.feed === 'world' && Number.isFinite(feed.at) && !!feed.data
    && WORLD_MARKETS.some(({ indexes }) => {
      const row = feed.data[indexes[0].symbol];
      return Number.isFinite(row?.time) && WORLD_RANGES.some(range => Number.isFinite(row[range]));
    });
}

export function countryQuotes(feed: WorldFeed, range: WorldRange): CountryQuote[] {
  return WORLD_MARKETS.flatMap(country => {
    const indexes = country.indexes.flatMap(item => {
      const row = feed.data[item.symbol];
      const change = row?.[range];
      return Number.isFinite(change) && Number.isSafeInteger(row?.time) && row.time > 0 && row.time * 1000 <= feed.at + 60_000
        ? [{ ...item, change: change!, time: row.time }] : [];
    });
    // Do not change the country's reference when only a secondary index has a reading.
    return indexes[0]?.symbol === country.indexes[0].symbol
      ? [{ id: country.id, change: indexes[0].change, indexes }] : [];
  });
}

/**
 * Até onde a cor satura em cada janela. Um dia de 2% já é um dia pesado; um ano de 2%
 * não é nada, então a régua tem de crescer com a janela, senão o mapa fica saturado
 * de verde em qualquer ano de alta.
 */
export const WORLD_BAND: Record<WorldRange, number> = { '1D': 2, '1W': 4, '1M': 8, YTD: 25 };

/** -1 é o fundo do vermelho, 1 é o topo do verde, 0 é o cinza do mapa. */
export function worldTone(change: number, range: WorldRange): number {
  const band = WORLD_BAND[range];
  /* Raiz para o movimento pequeno já sair do cinza: metade da banda já dá 70% da cor. */
  const part = Math.min(1, Math.abs(change) / band);
  return Math.sign(change) * Math.sqrt(part);
}

/** Quantas praças sobem, quantas caem, para a linha de rodapé. */
export function worldSpread(quotes: CountryQuote[]) {
  let up = 0;
  let down = 0;
  for (const quote of quotes) {
    if (quote.change > 0) up += 1;
    else if (quote.change < 0) down += 1;
  }
  return { up, down, flat: quotes.length - up - down };
}

/** As praças que mais andaram na janela, para a lista do canto. */
export const worldLeaders = (quotes: CountryQuote[], count: number) =>
  [...quotes].sort((a, b) => b.change - a.change).slice(0, count);

export type WorldMapSettings = {
  view: 'globe' | 'flat';
  range: WorldRange;
  /** A coluna de maiores altas e baixas, que a divisória fecha e abre. */
  aside?: boolean;
};

export const defaultWorldMap: WorldMapSettings = { view: 'globe', range: '1D' };

export function validWorldMap(value: unknown): value is WorldMapSettings {
  if (!value || typeof value !== 'object') return false;
  const { view, range, aside } = value as WorldMapSettings;
  return (view === 'globe' || view === 'flat') && WORLD_RANGES.includes(range)
    && (aside === undefined || typeof aside === 'boolean');
}
