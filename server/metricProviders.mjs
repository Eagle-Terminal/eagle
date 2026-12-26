const asDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : undefined;
const finite = value => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

function period(row) {
  return /^Q[1-4]$/.test(row.period ?? '') ? Number(row.period[1]) : row.period === 'FY' ? 0 : undefined;
}

function key(row) {
  return `${asDay(row.date) ?? ''}|${row.period ?? ''}`;
}

function statements(income, balance, cashflow) {
  const balanceByPeriod = new Map((balance ?? []).map(row => [key(row), row]));
  const cashflowByPeriod = new Map((cashflow ?? []).map(row => [key(row), row]));
  return (income ?? []).flatMap(report => {
    const date = asDay(report.date);
    if (!date) return [];
    const balance = balanceByPeriod.get(key(report));
    const cashflow = cashflowByPeriod.get(key(report));
    // Conservative publication bound for any joined input.
    const published = [report, balance, cashflow].filter(Boolean)
      .map(row => asDay(row.acceptedDate) ?? asDay(row.filingDate)).filter(Boolean).sort().at(-1);
    return [{
      date, published, fiscalYear: Number(report.fiscalYear ?? report.calendarYear) || undefined, quarter: period(report),
      currency: report.reportedCurrency, eps: finite(report.epsDiluted), revenue: finite(report.revenue),
      grossProfit: finite(report.grossProfit), pretaxIncome: finite(report.incomeBeforeTax),
      researchAndDevelopment: finite(report.researchAndDevelopmentExpenses),
      netIncome: finite(report.netIncome), equity: finite(balance?.totalStockholdersEquity),
      assets: finite(balance?.totalAssets), cash: finite(balance?.cashAndCashEquivalents),
      totalDebt: finite(balance?.totalDebt), longTermDebt: finite(balance?.longTermDebt),
      liabilities: finite(balance?.totalLiabilities), currentAssets: finite(balance?.totalCurrentAssets),
      currentLiabilities: finite(balance?.totalCurrentLiabilities),
      operatingCashFlow: finite(cashflow?.operatingCashFlow), capitalExpenditure: finite(cashflow?.capitalExpenditure),
      dividendsPaid: finite(cashflow?.netDividendsPaid) !== undefined ? Math.abs(cashflow.netDividendsPaid) : undefined,
    }];
  });
}

function profile(row, supply) {
  return {
    name: row?.companyName, description: row?.description, city: row?.city, state: row?.state, zip: row?.zip,
    country: row?.country, sector: row?.sector, industry: row?.industry, exchange: row?.exchange,
    website: row?.website, ceo: row?.ceo, employees: row?.fullTimeEmployees, phone: row?.phone,
    cik: /^\d{1,10}$/.test(String(row?.cik ?? '')) ? String(row.cik) : undefined,
    ipoDate: asDay(row?.ipoDate), marketCap: finite(row?.marketCap), price: finite(row?.price),
    sharesOutstanding: finite(supply?.outstandingShares), floatShares: finite(supply?.floatShares),
    type: row?.isEtf ? 'ETF' : row?.isAdr ? 'ADR' : row?.isFund ? 'FUND' :
      row?.isEtf === false && row?.isAdr === false && row?.isFund === false ? 'STOCK' : undefined,
  };
}

const makeRequest = (api, fetch) => async (pathname, query) => {
  const url = new URL(pathname, api.host);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  if (api.host.includes('financialmodelingprep')) url.searchParams.set('apikey', api.key);
  try {
    const response = await fetch(url, {
      headers: api.host.includes('massive') ? { Authorization: 'Bearer ' + api.key } : {},
      signal: AbortSignal.timeout(20_000), redirect: 'error',
    });
    if (!response.ok) return { status: response.status };
    const payload = await response.json();
    const rows = Array.isArray(payload) ? payload : payload?.results;
    return Array.isArray(rows) ? { rows } : { status: 'invalid-response' };
  } catch {
    return { status: 'unavailable' };
  }
};

/** Called by the per-symbol importer. Missing/forbidden datasets leave prior successful data intact. */
export async function collectMetricInputs(symbol, { fmpKey, massiveKey, basicFmp = false, fetch = globalThis.fetch, now = new Date() }) {
  const cut = now.toISOString().slice(0, 10), errors = [];
  const snapshot = { symbol };
  const collect = async (send, endpoint, query) => {
    const result = await send(endpoint, query);
    if (!result.rows) errors.push({ dataset: endpoint, status: result.status });
    return result.rows;
  };
  if (fmpKey) {
    const send = makeRequest({ host: 'https://financialmodelingprep.com', key: fmpKey }, fetch);
    const reportByReleaseDay = new Map();
    for (const [frequency, max] of [['quarter', 52], ['annual', 20]]) {
      const query = { symbol, period: frequency, limit: basicFmp ? 5 : max };
      const income = await collect(send, '/stable/income-statement', query);
      const balance = await collect(send, '/stable/balance-sheet-statement', query);
      const cashflow = await collect(send, '/stable/cash-flow-statement', query);
      if (income?.length) snapshot[frequency] = statements(income, balance, cashflow);
      if (frequency === 'quarter') {
        for (const row of income ?? []) {
          const date = asDay(row.filingDate);
          if (!date) continue;
          reportByReleaseDay.set(date, reportByReleaseDay.has(date) ? undefined : row);
        }
      }
      const rows = basicFmp && frequency === 'quarter' ? undefined :
        await collect(send, '/stable/analyst-estimates', { symbol, period: frequency, page: 0, limit: basicFmp ? 10 : 20 });
      if (rows) {
        snapshot.estimates ??= [];
        snapshot.estimates.push(...rows.filter(row => asDay(row.date) >= cut).map(row => ({
          date: asDay(row.date), published: cut, quarter: frequency === 'annual' ? 0 : Math.ceil(Number(row.date.slice(5, 7)) / 3),
          eps: finite(row.epsAvg), revenue: finite(row.revenueAvg),
        })));
      }
    }
    const details = await collect(send, '/stable/profile', { symbol });
    const supply = await collect(send, '/stable/shares-float', { symbol });
    if (details || supply) snapshot.profile = profile(details?.[0], supply?.[0]);
    const dividends = await collect(send, '/stable/dividends', basicFmp ? { symbol, limit: 5 } : { symbol });
    if (dividends) snapshot.dividends = dividends.filter(row => asDay(row.date)).map(row => ({
      date: asDay(row.date), published: asDay(row.declarationDate) ?? cut, amount: finite(row.dividend),
      adjustedAmount: finite(row.adjDividend), paymentDate: asDay(row.paymentDate), recordDate: asDay(row.recordDate),
      frequency: row.frequency,
    }));
    const earnings = await collect(send, '/stable/earnings', { symbol, limit: basicFmp ? 5 : 80 });
    if (earnings) snapshot.earnings = earnings.filter(row => asDay(row.date)).map(row => {
      const date = asDay(row.date);
      const report = reportByReleaseDay.get(date);
      return {
        date, published: cut, eps: finite(row.epsActual), epsEstimate: finite(row.epsEstimated),
        revenue: finite(row.revenueActual), revenueEstimate: finite(row.revenueEstimated),
        fiscalYear: Number(report?.fiscalYear) || undefined, quarter: period(report ?? {}),
      };
    });
    if (process.env.EAGLE_FMP_OWNERSHIP === '1') {
      const date = new Date(cut + 'T00:00:00Z');
      const ownership = [];
      for (let offset = 1; offset <= 8; offset++) {
        const start = new Date(Date.UTC(date.getUTCFullYear(), Math.floor(date.getUTCMonth() / 3) * 3 - 3 * offset, 1));
        const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 0)).toISOString().slice(0, 10);
        const rows = await collect(send, '/stable/institutional-ownership/symbol-positions-summary',
          { symbol, year: start.getUTCFullYear(), quarter: Math.floor(start.getUTCMonth() / 3) + 1 });
        const row = rows?.find(row => asDay(row.date) === end);
        if (row && (finite(row.investorsHolding) !== undefined || finite(row.ownershipPercent) !== undefined)) {
          ownership.push({ date: end, published: cut, fundCount: finite(row.investorsHolding), fundPct: finite(row.ownershipPercent) });
        }
      }
      if (ownership.length) snapshot.ownership = ownership;
    }
  }
  if (massiveKey) {
    const send = makeRequest({ host: 'https://api.massive.com', key: massiveKey }, fetch);
    const reports = await collect(send, '/stocks/v1/short-interest', { ticker: symbol, limit: 24, sort: 'settlement_date.desc' });
    if (reports) snapshot.shortInterest = reports.filter(row => asDay(row.settlement_date)).map(row => ({
      date: asDay(row.settlement_date), published: asDay(row.release_date) ?? cut,
      sharesShort: finite(row.short_interest), averageDailyVolume: finite(row.avg_daily_volume), daysToCover: finite(row.days_to_cover),
    }));
    if (process.env.EAGLE_BENZINGA_GUIDANCE === '1') {
      const rows = await collect(send, '/benzinga/v1/guidance', { ticker: symbol, limit: 100, sort: 'date.desc' });
      if (rows) snapshot.guidance = rows.flatMap(row => {
        const published = asDay(row.date);
        const quarter = period({ period: row.fiscal_period });
        const fiscalYear = Number(row.fiscal_year);
        if (!published || quarter === undefined || !Number.isInteger(fiscalYear) || fiscalYear < 1900 || row.positioning === 'secondary') return [];
        const midpoint = (min, max) => finite(min) !== undefined && finite(max) !== undefined ? (min + max) / 2 : undefined;
        return [{ date: published, published, quarter, fiscalYear, currency: row.currency,
          eps: midpoint(row.min_eps_guidance, row.max_eps_guidance),
          revenue: midpoint(row.min_revenue_guidance, row.max_revenue_guidance) }];
      });
    }
  }
  return { snapshot, errors };
}
