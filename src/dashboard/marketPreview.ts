import { DEFAULT_MARKET } from './marketData.ts';
import type { CompanyData, MarketData } from './marketData.ts';
import { fundamentalColumns } from './marketHistory.ts';
import { MARKET_EXTREME_SESSIONS } from './newHighsLows.ts';
import type { DailyMarketHistory } from './newHighsLows.ts';
import type { BreadthHistory } from './marketBreadth.ts';

// Test fixtures for the preview branch.
type SampleStock = {
  symbol: string;
  theme: string;
  daily: number;
  weekly: number;
  rating: number;
  price: number;
  movingAverage200: number;
  adr: number;
};

const demoStocks: SampleStock[] = [
  { symbol: 'ORBX', theme: 'Aerospace', daily: 3.42, weekly: 5.18, rating: 78, price: 108, movingAverage200: 93, adr: 5.8 },
  { symbol: 'NRTX', theme: 'Semiconductors', daily: 2.16, weekly: 4.09, rating: 92, price: 72, movingAverage200: 78, adr: 4.1 },
  { symbol: 'LUMA', theme: 'Clean energy', daily: 1.78, weekly: -0.82, rating: 61, price: 41, movingAverage200: 34, adr: 6.2 },
  { symbol: 'VYRA', theme: 'Infrastructure', daily: -0.64, weekly: 2.73, rating: 49, price: 85, movingAverage200: 81, adr: 2.4 },
  { symbol: 'QORA', theme: 'Software', daily: -1.12, weekly: -2.19, rating: 35, price: 35, movingAverage200: 39, adr: 4.9 },
  { symbol: 'VELX', theme: 'Robotics', daily: 0.85, weekly: 1.56, rating: 67, price: 62, movingAverage200: 57, adr: 5.2 },
];

const profiles: Record<string, [string, string, string]> = {
  ORBX: ['The company started by developing satellite components and now supplies systems for orbital missions.', 'Clara Mendes leads the aerospace expansion strategy.', 'Atlas Orbital and Vega Systems work together on satellite integration projects.'],
  NRTX: ['The company began as a circuit lab and now designs chips for industrial equipment.', 'Rafael Monteiro leads product development and industrial expansion.', 'Silica Labs and Delta Foundry develop circuits together.'],
  LUMA: ['The company began with commercial solar projects and expanded into energy storage systems.', 'Luiza Vieira leads its clean energy expansion projects.', 'Sol Norte and Atlas Grid develop storage systems together.'],
  VYRA: ['The company began by building local networks and now maintains regional infrastructure corridors.', 'Miguel Dias leads deployment and operations projects.', 'Rota Nova and Atlas Grid participate in expansion projects.'],
  QORA: ['The company built tools for operations teams and expanded into enterprise software.', 'Isabela Reis leads platform development.', 'Delta Cloud and Nexo Data collaborate on integrations.'],
  VELX: ['The company started by automating assembly lines and now develops robots for factories and logistics centers.', 'Pedro Lopes leads industrial robotics.', 'Nexo Automation and Rota Nova collaborate on logistics projects.'],
};

const previewQuarters = [
  { period: 'Q1 2025', epsChange: 16.8, salesChange: 15.4 },
  { period: 'Q2 2025', epsChange: 18.9, salesChange: 10.4 },
  { period: 'Q3 2025', epsChange: 11.5, salesChange: 10 },
  { period: 'Q4 2025', epsChange: 2.6, salesChange: 5 },
  { period: 'Q1 2026', epsChange: -7, salesChange: -2.2 },
  { period: 'Q2 2026', epsChange: -20.2, salesChange: -4 },
  { period: 'Q3 2026', epsChange: -27.7, salesChange: -7.3 },
  { period: 'Q4 2026', epsChange: -35.3, salesChange: -11.7, estimated: true },
  { period: 'Q1 2027', epsChange: -14.1, salesChange: 4.7, estimated: true },
];

const classifications: Record<string, [string, string, string, string]> = {
  ORBX: ['Industrials', 'Aerospace & Defense', 'Aerospace & Defense', 'Capital Goods'],
  NRTX: ['Information Technology', 'Semiconductors & Semiconductor Equipment', 'Semiconductors', 'Semiconductors & Semiconductor Equipment'],
  LUMA: ['Utilities', 'Independent Power and Renewable Electricity Producers', 'Renewable Electricity', 'Utilities'],
  VYRA: ['Industrials', 'Construction & Engineering', 'Construction & Engineering', 'Capital Goods'],
  QORA: ['Information Technology', 'Software', 'Application Software', 'Software & Services'],
  VELX: ['Industrials', 'Machinery', 'Industrial Machinery & Supplies & Components', 'Capital Goods'],
};
const fundDates = ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30'];

const companies: Record<string, CompanyData> = Object.fromEntries(demoStocks.map((stock, index) => {
  const { symbol, theme } = stock;
  const [history, ceo, partnerships] = profiles[symbol];
  const [sector, industry, subIndustry, industryGroup] = classifications[symbol];
  return [symbol, { assetClass: 'Stocks', history, ceo, partnerships, theme, sector, industry, subIndustry, industryGroup,
    websites: ['https://example.com/' + symbol.toLowerCase()],
    fundCounts: Object.fromEntries(fundDates.map((date, quarter) => [date, 42 + index * 7 - quarter * 2])),
  }];
}));

const watchMetrics: NonNullable<MarketData['watchMetrics']> = Object.fromEntries(demoStocks.map((stock, index) => [stock.symbol, {
  PRICE: stock.price, MA200: stock.movingAverage200, ADR: stock.adr,
  ATR: 1.12, EPS: 2.7, RS: stock.rating, PCT_D: stock.daily, PCT_WTD: stock.weekly,
  DIVIDEND_YIELD: 1.5, MARKET_CAP: stock.price / 8.7,
  BARS_D: 1, BARS_W: 2, RS_COMPOSITE: stock.rating - 8, RS_EPS: stock.rating + 6,
  ADR_VS_LOD: 0.94, ATR21E: 1.12, ATR50S: 1.06,
  RUN_RATE_50D: 80 + index * 17,
}]));

const fundamentals = Object.fromEntries(demoStocks.map(stock => [stock.symbol,
  Object.fromEntries(previewFundamentals(stock).flatMap((column, group) =>
    column.map((value, index) => [fundamentalColumns[group][index], value]))),
]));
const year = new Date().getFullYear() - 1;
const financialResults = Object.fromEntries(demoStocks.map(stock => {
  const results = (count: number, factor: number) => ({
    eps: (stock.rating / 30 - count * 0.16) * factor,
    sales: (4.5 - count * 0.18) * factor,
  });
  return [stock.symbol, {
    quarter: previewQuarters.map((period, index) => ({ ...period, ...results(index, 1) })),
    annual: Array.from({ length: 7 }, (_, index) => ({ period: String(year - index), ...results(index, 4), epsChange: 13 - index, salesChange: 9 - index })),
  }];
}));
const priceHistory = Object.fromEntries(demoStocks.map((stock, index) => [stock.symbol,
  Object.fromEntries(Array.from({ length: 24 }, (_, day) => [
    `2026-10-${String(day + 1).padStart(2, '0')}`,
    stock.price * (0.9 + day / 250 + Math.sin(day / (2 + index) + index) * 0.065),
  ])),
]));

export const PREVIEW_MARKET: MarketData = {
  ...DEFAULT_MARKET,
  lists: DEFAULT_MARKET.lists.map(list => list.id === 'favorites' ? { ...list, symbols: ['ORBX', 'NRTX'] } : list),
  companies,
  watchMetrics,
  fundamentals,
  financialResults,
  priceHistory,
};

const previewSessions: string[] = [];
for (const day = new Date(Date.UTC(2026, 9, 30)); previewSessions.length <= MARKET_EXTREME_SESSIONS; day.setUTCDate(day.getUTCDate() - 1)) {
  if (day.getUTCDay() % 6) previewSessions.push(day.toISOString().slice(0, 10));
}
previewSessions.reverse();

// Additional synthetic symbols make the rankings and overflow visible in the preview.
const extremeCohorts = [
  ['TE', 'Information Technology', 'Software & Services', 'Software', 'Application Software', 8, 6],
  ['IN', 'Industrials', 'Capital Goods', 'Machinery', 'Industrial Machinery & Supplies & Components', 7, 10],
  ['FI', 'Financials', 'Banks', 'Banks', 'Regional Banks', 5, 7],
  ['HC', 'Health Care', 'Pharmaceuticals, Biotechnology & Life Sciences', 'Biotechnology', 'Biotechnology', 4, 6],
  ['EN', 'Energy', 'Energy', 'Oil, Gas & Consumable Fuels', 'Oil & Gas Exploration & Production', 3, 0],
  ['UT', 'Utilities', 'Utilities', 'Electric Utilities', 'Electric Utilities', 2, 3],
  ['CD', 'Consumer Discretionary', 'Consumer Services', 'Hotels, Restaurants & Leisure', 'Restaurants', 1, 4],
] as const;

const extremeSamples = extremeCohorts.flatMap(([prefix, sector, industryGroup, industry, subIndustry, highs, lows]) =>
  ([{ suffix: 'H', direction: 1, count: highs }, { suffix: 'L', direction: -1, count: lows }]).flatMap(
    ({ suffix, direction, count }) => Array.from({ length: count }, (_, index) => ({
      symbol: `${prefix}${suffix}${index + 1}`, price: 18 + index * 4, direction,
      classification: { sector, industryGroup, industry, subIndustry },
    }))));

export const PREVIEW_EXTREME_COMPANIES: Record<string, CompanyData> = {
  ...companies,
  ...Object.fromEntries(extremeSamples.map(({ symbol, classification }) => [symbol, classification])),
};

const previewExtremeQuotes = [
  ...demoStocks.map((stock, index) => ({ symbol: stock.symbol, price: stock.price, direction: Math.sign(stock.daily), volume: 450_000 + index * 260_000 })),
  ...extremeSamples.map(({ symbol, price, direction }, index) => ({ symbol, price, direction, volume: 130_000 + index % 12 * 20_000 })),
];

export const PREVIEW_BUBBLE_METRICS: NonNullable<MarketData['watchMetrics']> = Object.fromEntries(
  previewExtremeQuotes.map(({ symbol, price, direction }, index) => {
    const change = direction * (0.25 + index * 29 % 106 / 17);
    return [symbol, watchMetrics[symbol] ?? {
      RUN_RATE_50D: 64 + (index * 47 % 223) + (index % 13 === 0 ? 240 : 0),
      PCT_D: change, PCT_WTD: change * (1.3 + index % 4 / 5), PRICE: price,
      MARKET_CAP: (8 + index % 19) * price / 40,
      ADR: 1.1 + (index % 18) / 5, ATR: 0.5 + (index % 9) / 4,
      EPS: 0.6 + (index % 16) / 12, RS: 25 + index * 11 % 71, DIVIDEND_YIELD: index % 8 / 3,
    }];
  }));

export const PREVIEW_DAILY_BARS: DailyMarketHistory = Object.fromEntries(
  previewExtremeQuotes.map(({ symbol, price, direction, volume }) => [symbol, previewSessions.map((date, session) => {
    const close = session === MARKET_EXTREME_SESSIONS ? price : price * (1 - direction * .05 + Math.sin(session / 10) * .02);
    return { date, high: close * 1.01, low: close * .99, close, volume: volume + session % 17 * 18_000 };
  })]));

export const PREVIEW_VISUALIZATION_METRICS: NonNullable<MarketData['watchMetrics']> = Object.fromEntries(
  Object.entries(PREVIEW_BUBBLE_METRICS).map(([ticker, metrics]) => {
    const volume = PREVIEW_DAILY_BARS[ticker]?.at(-1)?.volume;
    return [ticker, typeof volume === 'number' ? { ...metrics, VOLUME: volume } : metrics];
  }));

const stagePreviewGroups = [
  ['MAT', 'Materials', 'Materials', 'Chemicals', 'Specialty Chemicals'],
  ['REA', 'Real Estate', 'Equity Real Estate Investment Trusts (REITs)', 'Industrial REITs', 'Industrial REITs'],
  ['CST', 'Consumer Staples', 'Food, Beverage & Tobacco', 'Food Products', 'Packaged Foods & Meats'],
  ['COM', 'Communication Services', 'Media & Entertainment', 'Media', 'Publishing'],
] as const;
const stageOnlyCompanies = Object.fromEntries(stagePreviewGroups.flatMap(([prefix, sector, industryGroup, industry, subIndustry]) =>
  Array.from({ length: 5 }, (_, index) => [prefix + 'S' + (index + 1), { sector, industryGroup, industry, subIndustry }] as const)));
export const PREVIEW_STAGE_COMPANIES: Record<string, CompanyData> = { ...PREVIEW_EXTREME_COMPANIES, ...stageOnlyCompanies };

// The demo covers all four classifier branches with an uneven market distribution.
const stageTrends = [[1.05, .76], [.64, .95], [1.01, 1.31], [1.36, 1.07]] as const;
const stageTrendCycle = [1, 3, 1, 3, 2, 1, 3, 0, 3, 1, 3, 2, 1, 3, 3, 1] as const;
const stagePreviewHistories = Object.entries(PREVIEW_DAILY_BARS);
const stageExampleHistories = Object.keys(stageOnlyCompanies).map((symbol, index) =>
  [symbol, stagePreviewHistories[index % stagePreviewHistories.length][1]] as const);
export const PREVIEW_STAGE_BARS: DailyMarketHistory = Object.fromEntries([...stagePreviewHistories, ...stageExampleHistories]
  .map(([symbol, history], index) => {
    const [start, end] = stageTrends[stageTrendCycle[index % stageTrendCycle.length]];
    const price = history.at(-1)!.close;
    return [symbol, history.map((bar, session) => {
      if (session >= history.length - 2) return bar;
      const close = price * (start + (end - start) * session / (history.length - 3));
      return { ...bar, close, high: close * 1.01, low: close * .99 };
    })];
  }));

let breadthStageBars: DailyMarketHistory | undefined;

// Give the breadth chart distinct price cycles while keeping the last demo closes.
export function previewBreadthStageBars(): DailyMarketHistory {
  return breadthStageBars ??= Object.fromEntries(
    Object.entries(PREVIEW_STAGE_BARS).map(([symbol, history], index) => [symbol, history.map((bar, session) => {
      const remaining = history.length - 1 - session;
      if (remaining === 0) return bar;
      const weight = Math.min(1, remaining / 25);
      const phase = index * 2.4;
      const cycle = .15 * Math.sin(session / (19 + index % 12) + phase) +
        .06 * Math.sin(session / 13) + .025 * Math.sin(session / 4 + phase);
      const factor = Math.exp(weight * cycle);
      return { ...bar, close: bar.close * factor, high: bar.high * factor, low: bar.low * factor };
    })]));
}

const breadthExampleHistories = stageExampleHistories.map(([symbol, history], index) =>
  [symbol, history.map((bar, session) => {
    if (session === history.length - 1) return bar;
    const change = session === history.length - 2 ? ((index % 7) - 3) * .008 : .025 * Math.sin(session / 9);
    const close = history.at(-1)!.close * (1 + change);
    return { ...bar, close, high: close * 1.01, low: close * .99 };
  })] as const);

export const PREVIEW_BREADTH_BARS: BreadthHistory = Object.fromEntries([...stagePreviewHistories, ...breadthExampleHistories]
  .map(([symbol, history], index) => {
    const last = history.at(-1)!;
    const open = last.close * (1 + ((index % 13) - 6) * .0013);
    return [symbol, [...history.slice(0, -1), { ...last, open, onVolume: index % 5 < 2 }]];
  }));

export function withPreviewData(data: MarketData) {
  const savedCompanies = data.companies;
  const missingGroups = savedCompanies && Object.entries(companies).filter(([ticker]) =>
    savedCompanies[ticker] && !savedCompanies[ticker].industryGroup);
  if (savedCompanies && !missingGroups?.length && data.watchMetrics && data.fundamentals && data.financialResults && data.priceHistory) return data;
  const companyData = missingGroups?.length ? { ...savedCompanies, ...Object.fromEntries(missingGroups.map(([ticker, company]) =>
    [ticker, { ...savedCompanies?.[ticker], industryGroup: company.industryGroup }])) } : savedCompanies ?? companies;
  return { ...data, companies: companyData, watchMetrics: data.watchMetrics ?? watchMetrics,
    fundamentals: data.fundamentals ?? fundamentals, financialResults: data.financialResults ?? financialResults, priceHistory: data.priceHistory ?? priceHistory };
}

function previewFundamentals(stock: SampleStock) {
  return [
    [stock.rating, stock.rating - 4, stock.rating + 3, stock.rating - 6, stock.rating - 8, stock.rating + 1, 'B', 'A',
      '1,14', '0,8', '1,2', '1,5%', '—', '52 M', '3,2%'],
    ['12,4%', '4,6%', 'B', '8,2%', '16,8%', '14,2%', '0,42 B', '1,7 B', '0,12 B', '24,6', '22,4', '3,2', '18,1%', '2,1 M'],
  ];
}
