const day = /^\d{4}-\d{2}-\d{2}$/;
const forms = new Set(['10-Q', '10-Q/A', '10-K', '10-K/A']);
const fields = {
  eps: ['EarningsPerShareDiluted'],
  revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet', 'Revenues'],
  netIncome: ['NetIncomeLoss', 'ProfitLoss'],
  pretaxIncome: ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest'],
  grossProfit: ['GrossProfit'],
  researchAndDevelopment: ['ResearchAndDevelopmentExpense'],
  cash: ['CashAndCashEquivalentsAtCarryingValue'],
  assets: ['Assets'],
  liabilities: ['Liabilities'],
  equity: ['StockholdersEquity'],
  currentAssets: ['AssetsCurrent'],
  currentLiabilities: ['LiabilitiesCurrent'],
  longTermDebt: ['LongTermDebtNoncurrent'],
  operatingCashFlow: ['NetCashProvidedByUsedInOperatingActivities'],
  capitalExpenditure: ['PaymentsToAcquirePropertyPlantAndEquipment'],
  dividendsPaid: ['PaymentsOfDividendsCommonStock', 'PaymentsOfDividends'],
};

function statementRows(facts, frequency) {
  const company = facts?.facts?.['us-gaap'];
  if (!company) return [];
  const source = (tag, field) => company[tag]?.units?.[field === 'eps' ? 'USD/shares' : 'USD'] ?? [];
  const reports = new Map();
  for (const tag of fields.revenue) {
    for (const item of source(tag, 'revenue')) {
      if (!forms.has(item.form) || !day.test(item.start ?? '') || !day.test(item.end ?? '') || !day.test(item.filed ?? '')) continue;
      const duration = (Date.parse(item.end) - Date.parse(item.start)) / 86_400_000;
      if (frequency === 'annual' ? duration < 345 || duration > 385 : duration < 75 || duration > 105) continue;
      // Repeated comparative observations may carry the filer’s current FY/FP. Only use the initial filing for the period.
      const delay = (Date.parse(item.filed) - Date.parse(item.end)) / 86_400_000;
      if (delay < 0 || delay > 120 || frequency === 'annual' && item.fp !== 'FY' ||
          frequency === 'quarter' && !/^Q[1-3]$/.test(item.fp ?? '')) continue;
      const previous = reports.get(item.end);
      if (!previous || item.filed < previous.filed) reports.set(item.end, item);
    }
  }
  const result = [];
  for (const report of reports.values()) {
    const row = {
      date: report.end, published: report.filed, fiscalYear: report.fy,
      quarter: frequency === 'annual' ? 0 : Number(report.fp[1]), currency: 'USD',
    };
    for (const [field, tags] of Object.entries(fields)) {
      const matching = tags.flatMap(tag => source(tag, field)).find(item =>
        item.accn === report.accn && item.end === report.end && typeof item.val === 'number' &&
        (['cash', 'assets', 'liabilities', 'equity', 'currentAssets', 'currentLiabilities', 'longTermDebt'].includes(field)
          ? !item.start : item.start === report.start));
      if (matching) row[field] = matching.val;
    }
    result.push(row);
  }
  return result.sort((a, b) => b.date.localeCompare(a.date)).slice(0, frequency === 'annual' ? 20 : 60);
}

export async function collectSecStatements(symbol, tickerIndex, { userAgent, knownCik, fetch = globalThis.fetch }) {
  const request = async address => {
    const response = await fetch(address, { headers: { 'User-Agent': userAgent, Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000), redirect: 'error' });
    if (!response.ok) throw Object.assign(new Error('SEC response'), {
      status: response.status, dataset: new URL(address).hostname === 'data.sec.gov' ? 'SEC companyfacts' : 'SEC ticker index',
    });
    return response.json();
  };
  const hasCik = /^\d{1,10}$/.test(String(knownCik ?? '')) && Number(knownCik) > 0;
  const index = hasCik ? tickerIndex : tickerIndex ?? await request('https://www.sec.gov/files/company_tickers.json');
  const entity = index && Object.values(index).find(row => row.ticker === symbol);
  const identifier = hasCik ? Number(knownCik) : entity?.cik_str;
  if (!Number.isInteger(identifier) || identifier < 1) return { index, snapshot: {} };
  const cik = String(identifier).padStart(10, '0');
  const facts = await request('https://data.sec.gov/api/xbrl/companyfacts/CIK' + cik + '.json');
  const quarter = statementRows(facts, 'quarter'), annual = statementRows(facts, 'annual');
  return { index, snapshot: { quarter, annual, profile: { name: facts.entityName ?? entity?.title, cik } } };
}
