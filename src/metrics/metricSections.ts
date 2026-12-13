import { metricCatalog } from './catalog.ts';
import type { Metric } from './catalog.ts';
import type { MetricValues } from './inputs.ts';
import { normalizeSearch } from '../dashboard/SearchField.tsx';

export const metricSections = [
  'General', 'Earnings', 'Sales', 'Sector & Industry', 'Fundamentals', 'Price & Volume',
  'Technicals', 'Institutions & Insiders', 'Proprietary Ratings', 'Pre/Post Market',
] as const;
type Section = typeof metricSections[number];

// Keep the names stored in Eagle layouts and templates as searchable aliases.
export const eagleLabels = new Map<string, string>([
  ['LAB-10005', 'Shares in Float'], ['MS-028', 'Earnings Stability'],
  ['LAB-20250', 'Dividend Yield'], ['LAB-20252', 'Ex-Div Date'], ['MS-108', 'PreTax Margin'],
  ['MS-106', 'Return on Equity'], ['LAB-20255', 'P/E'], ['LAB-20257', 'Forward P/E'],
  ['MS-125', 'Price Sales'], ['MS-094', 'U/D Vol Ratio'], ['MS-104', 'Alpha'], ['LAB-20487', 'Beta'],
  ['LAB-20623', 'Short Interest'], ['LAB-20625', 'Short Interest Float'],
  ['MS-001', 'Composite Rating'], ['LAB-10540', 'EPS Rating'], ['MS-003', 'RS Rating'],
  ['MS-082', '3 Month RS'], ['MS-083', '6 Month RS'], ['MS-004', 'Group RS Rating'],
  ['MS-006', 'Acc/Dis Rating'], ['MS-005', 'SMR Rating'],
]);
export const eagleMetricIds = new Map([...eagleLabels].map(([id, label]) => [label, id]));

// These fields have no exact period, unit or ownership definition in the catalog.
const eagleOnly: [Section, string, string][] = [
  ['Earnings', 'EPS Growth', 'EPS Growth Rate'], ['Earnings', 'EPS Surprise', 'Earnings Surprise'],
  ['Sales', 'Sales Growth', 'Sales Growth Rate'], ['Fundamentals', 'Cash Flow', 'Cash Flow'],
  ['Fundamentals', 'Debt & Liquidity', 'Debt'], ['Fundamentals', 'R&D', 'R&D'],
  ['Institutions & Insiders', 'Fund Ownership', 'Mutual Fund %'],
];

// MarketSurge fields join the same families as the Lab fields.
const marketSurge: [Section, string, number[]][] = [
  ['General', 'Security Type', [136, 137, 139]],
  ['General', 'Company Profile', [140, 143, 144, 145]],
  ['General', 'IBD Lists', [146, 147, 148, 149]],
  ['Earnings', 'EPS Acceleration', [11]], ['Earnings', 'EPS Estimates', [18, 41, 42]],
  ['Earnings', 'EPS Growth', [16, 17, 22, 23, 24, 25, 26, 27, 36, 43]],
  ['Earnings', 'Reported EPS', [28, 35, 37, 38, 39, 40]],
  ['Sales', 'Sales Acceleration', [51, 52]], ['Sales', 'Sales Growth', [50, 53, 54, 55]],
  ['Sector & Industry', 'Classification', [57]], ['Sector & Industry', 'Group Highs & Lows', [156, 157, 158, 159]],
  ['Sector & Industry', 'Group & Index Statistics', [160, 161, 162, 163, 164, 165]],
  ['Fundamentals', 'Valuation', [60, 118, 119, 120, 121, 123, 124, 125, 126, 129, 130]],
  ['Fundamentals', 'Return on Equity', [106, 107]], ['Fundamentals', 'Pre-Tax Margin', [108]],
  ['Fundamentals', 'After-Tax Margin', [109, 110, 111, 112, 113, 114, 115, 116]],
  ['Fundamentals', 'Cash Flow', [127, 128]], ['Fundamentals', 'Debt & Liquidity', [131, 133, 134, 135]],
  ['Fundamentals', 'Dividends', [170]],
  ['Price & Volume', 'Relative Volume', [92, 93, 94, 97, 98, 99]], ['Price & Volume', 'Highs & Lows', [166]],
  ['Technicals', 'Relative Strength', [79, 80, 81]], ['Technicals', 'ATR', [100, 101, 102, 103]],
  ['Technicals', 'Alpha & Beta', [104, 105]], ['Technicals', 'Short Interest', [153, 154, 155]],
  ['Institutions & Insiders', 'Fund Ownership', [65]],
  ['Proprietary Ratings', 'IBD Ratings', [1, 2, 3, 4, 5, 6, 82, 83, 169]],
  ['Proprietary Ratings', 'Group Rank', [56]],
];
const destinations = new Map<string, { section: Section; family: string }>();
for (const [section, family, numbers] of marketSurge) {
  for (const number of numbers) destinations.set('MS-' + String(number).padStart(3, '0'), { section, family });
}

function labFamily({ category, family, name }: Metric) {
  switch (category) {
    case 'General':
      if (['Último preço', 'Abertura', 'Máxima', 'Mínima', 'Volume'].includes(family)) return 'Quotes';
      if (['Capitalização', 'Float', 'Ações em circulação'].includes(family)) return 'Shares & Market Cap';
      if (family === 'Participação em índice') return 'Index Membership';
      if (['Tipo de ativo', 'Bolsa', 'ETF/ETN'].includes(family)) return 'Security Type';
      return 'Company Profile';
    case 'Earnings':
    case 'Sales': {
      const base = category === 'Sales' ? 'Sales' : 'EPS';
      if (family.includes('resultado')) return 'Earnings Dates';
      if (family.startsWith('Surpresa')) return base + ' Surprise';
      if (family.startsWith('Aceleração')) return base + ' Acceleration';
      if (/guidance/i.test(family)) return base + ' Guidance';
      if (/crescimento/i.test(family)) return base + ' Growth';
      if (family.includes('estimad')) return base + ' Estimates';
      return 'Reported ' + base;
    }
    case 'Sector & Industry': return 'Classification';
    case 'Fundamentals':
      if (/dividendo|^Data |^Dividend/.test(family)) return 'Dividends';
      if (family.includes('bruta')) return 'Gross Margin';
      if (family.includes('antes de impostos')) return 'Pre-Tax Margin';
      if (family.includes('líquida')) return 'Net Margin';
      if (family === 'AT Profit (%)') return 'After-Tax Margin';
      if (family === 'ROE') return 'Return on Equity';
      if (family === 'ROA') return 'Return on Assets';
      if (family === 'Annual ROE & ROA') return 'Annual Returns';
      return 'Valuation';
    case 'Price & Volume':
      if (family === 'Variação de preço') return name.startsWith('$') ? 'Price Change ($)' : 'Price Change (%)';
      if (family.includes('VWAP')) return 'VWAP';
      if (/SMA|EMA/.test(family)) return 'Price vs. Moving Averages';
      if (/máxima|mínima/i.test(family)) return 'Highs & Lows';
      if (/Gap|Closing range|sessão passada/.test(family)) return 'Gaps & Ranges';
      if (/float/i.test(family)) return 'Float Turnover';
      if (/relativo|alta\/baixa|maior volume/.test(family)) return 'Relative Volume';
      if (family === 'Movimento implícito') return 'Implied Move';
      return 'Volume';
    case 'Technicals':
      if (family === 'Beta') return 'Alpha & Beta';
      if (/OHLC|Abertura/.test(family)) return 'Open, High, Low & Close';
      if (/média móvel|médias móveis|SMA/i.test(family)) return 'Moving Averages';
      if (/RS|força relativa|S&P/.test(family)) return 'Relative Strength';
      if (family.includes('ATR')) return 'ATR';
      if (family.includes('ADR')) return 'ADR';
      if (family.includes('Bollinger')) return 'Bollinger Bands';
      if (/short interest|short como|dias para cobertura/i.test(family)) return 'Short Interest';
      if (/doji|star|hammer|harami|engulfing|kicker|piercing|hanging|dark cloud|crows|soldiers|strike|wick/i.test(family)) return 'Candlestick Patterns';
      if (/Weinstein|Power Trend|Linearity/.test(family)) return 'Trend & Stages';
      return 'Chart Patterns';
    case 'Institutions & Insiders':
      if (family.includes('insiders')) return 'Insider Ownership';
      return family.startsWith('Quantidade') ? 'Fund Count' : 'Fund Ownership';
    case 'Proprietary Ratings':
      if (family === 'RS') return 'Relative Strength';
      if (family === 'AS' || family === 'MS' || family === 'RMV') return 'AS, MS & RMV';
      if (family.endsWith(' Rank') && !['A/D Rank', 'Fundamental Rank', 'Time Rank'].includes(family)) return family;
      return 'Lab Ratings';
    case 'Pre/Post Market': return name.startsWith('Pre ') ? 'Pre Market' : 'Post Market';
    default: return category;
  }
}

export type PanelField = { label: string; key: string; metric?: Metric; search: string };
function groupPanelFields(catalog: readonly Metric[]) {
  const sections = new Map(metricSections.map(section => [section, new Map<string, PanelField[]>()]));
  function add(section: Section, family: string, label: string, metric?: Metric) {
    const families = sections.get(section)!;
    const fields = families.get(family) ?? [];
    const key = metric?.formulaKey ?? label;
    const search = normalizeSearch([section, family, label, key, metric?.name, metric?.marketSurgeName,
      metric?.family, metric?.category, metric?.domain].join(' '));
    fields.push({ label, key, metric, search });
    families.set(family, fields);
  }
  for (const metric of catalog) {
    const target = destinations.get(metric.id);
    const section = target?.section ?? metricSections.find(name => name === metric.category) ?? 'General';
    add(section, target?.family ?? labFamily(metric), eagleLabels.get(metric.id) ?? metric.name, metric);
  }
  for (const [section, family, label] of eagleOnly) add(section, family, label);
  return [...sections].map(([name, families]) => ({
    name, families: [...families].map(([name, fields]) => ({ name, fields })),
  }));
}

export const panelSections = groupPanelFields(metricCatalog);
export const panelFields = new Map(panelSections.flatMap(section =>
  section.families.flatMap(family => family.fields.map(field => [field.key, field] as const))));

export type Fundamentals = Record<string, string | number>;
export function panelFieldValue(key: string, symbol: string | null, values?: MetricValues, fundamentals?: Fundamentals) {
  const field = panelFields.get(key);
  if (!field) return undefined;
  if (key === 'LAB_0') return symbol ?? undefined;
  const value = field.metric && values?.[field.metric.id];
  return value ?? fundamentals?.[field.label];
}

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
export function formatPanelValue(value: string | number | boolean | undefined) {
  if (typeof value === 'number') return Number.isFinite(value) ? numberFormat.format(value) : '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value ?? '-';
}
