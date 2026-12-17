import { easternCalendarDate, validCalendarDate } from '../src/dashboard/calendarDates.ts';

function date(value) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const iso = match && [match[3], match[1].padStart(2, '0'), match[2].padStart(2, '0')].join('-');
  return validCalendarDate(iso) ? iso : undefined;
}

const tables = {
  incomeStatementTable: {
    'Total Revenue': 'revenue', 'Gross Profit': 'grossProfit',
    'Earnings Before Tax': 'pretaxIncome', 'Net Income': 'netIncome',
  },
  balanceSheetTable: {
    'Total Assets': 'assets', 'Total Equity': 'equity', 'Total Liabilities': 'liabilities',
    'Total Current Assets': 'currentAssets', 'Total Current Liabilities': 'currentLiabilities',
    'Long-Term Debt': 'longTermDebt', 'Cash and Cash Equivalents': 'cash',
  },
  cashFlowTable: { 'Net Cash Flow-Operating': 'operatingCashFlow', 'Capital Expenditures': 'capitalExpenditure' },
};

function statements(payload, annual, published) {
  const periods = new Map();
  for (const [table, labels] of Object.entries(tables)) {
    const { rows, headers } = payload?.[table] ?? {};
    if (!Array.isArray(rows) || headers?.value1 !== (annual ? 'Period Ending:' : 'Quarterly Ending:')) continue;
    for (const [column, label] of Object.entries(headers)) {
      const end = date(label);
      if (!end || end > published) continue;
      const row = periods.get(end) ?? { date: end, currency: 'USD', published };
      for (const item of rows) {
        if (!Object.hasOwn(labels, item?.value1)) continue;
        const match = /^(-?)\$([\d,]+)$/.exec(item[column]);
        // Nasdaq's statement tables are denominated in thousands of USD.
        const value = match && Number(match[1] + match[2].replaceAll(',', '')) * 1000;
        if (Number.isSafeInteger(value)) row[labels[item.value1]] = value;
      }
      periods.set(end, row);
    }
  }
  return [...periods.values()].filter(row => Number.isFinite(row.revenue)).sort((a,b) => b.date.localeCompare(a.date));
}

// Used exclusively for latest requests. The public tables lack filing dates, so use the observation
// day as a conservative bound. Never assign these figures to a historical observation.
export async function collectNasdaqStatements(symbol, fetch) {
  const read = async path => {
    const response = await fetch('https://api.nasdaq.com/api/company/' + encodeURIComponent(symbol) + '/' + path,
      { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) return;
    const { data, status } = await response.json();
    if (status?.rCode === 200 && (data?.symbol ?? data?.Symbol?.value)?.toUpperCase() === symbol) return data;
  };
  const [yearly, quarterly, profile, surprises] = await Promise.all(
    ['financials?frequency=1', 'financials?frequency=2', 'company-profile', 'earnings-surprise'].map(path => read(path).catch(() => undefined)));
  const published = easternCalendarDate();
  const annual = statements(yearly, true, published), quarter = statements(quarterly, false, published);
  if (!annual.length && !quarter.length) return;
  for (const row of annual) Object.assign(row, { quarter: 0, fiscalYear: Number(row.date.slice(0, 4)) });
  // Assign Q4 at a known fiscal year end. Skip inferred labels across gaps or stub periods.
  const anchor = quarter.findIndex(row => row.date === annual[0]?.date);
  if (anchor >= 0 && quarter.every((row, i) => {
    const days = (Date.parse(quarter[i-1]?.date) - Date.parse(row.date)) / 86400000;
    return !i || (days >= 75 && days <= 106);
  })) for (const [i, row] of quarter.entries()) {
    row.quarter = (3 + anchor - i) % 4 + 1;
    row.fiscalYear = annual[0].fiscalYear + Number(i < anchor);
  }
  const earnings = [];
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  for (const item of surprises?.earningsSurpriseTable?.rows ?? []) {
    const reported = date(item.dateReported);
    const period = quarter.find(row => month.format(new Date(row.date)) === item.fiscalQtrEnd);
    if (!reported || !period || reported < period.date || reported > published || !Number.isFinite(item.eps)) continue;
    const estimate = /^-?\d+(\.\d+)?$/.test(item.consensusForecast) ? Number(item.consensusForecast) : undefined;
    // Keep Zacks actual and consensus EPS in the earnings series, separate from SEC diluted EPS.
    earnings.push({ date: reported, published: reported, eps: item.eps, epsEstimate: estimate,
      fiscalYear: period.fiscalYear, quarter: period.quarter });
  }
  return { annual, quarter, earnings, profile: {
    name: profile?.CompanyName?.value, sector: profile?.Sector?.value,
    industry: profile?.Industry?.value, website: profile?.CompanyUrl?.value, description: profile?.CompanyDescription?.value,
  } };
}
