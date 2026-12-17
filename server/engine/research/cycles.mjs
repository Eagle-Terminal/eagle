// Closed months only. Quarterly real and potential GDP are paired by quarter, never carried into the next one.
export function monthly(csv, today) {
  const values = new Map();
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [day, value] = line.split(',');
    const month = day.slice(0, 7);
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !value?.trim() || !Number.isFinite(Number(value)) || month >= today.slice(0, 7)) continue;
    if (!values.has(month) || day > values.get(month).day) values.set(month, { day, value: Number(value) });
  }
  return new Map([...values].sort(([a],[b]) => a.localeCompare(b)).map(([m, entry]) => [m, entry.value]));
}
function shift(month, delta) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}
function consecutive(rows) {
  let i = rows.length - 1;
  while (i > 0 && shift(rows[i].month, -1) === rows[i-1].month) i--;
  if (rows.length - i < 4) throw new Error('Insufficient contiguous cycle data');
  return rows.slice(i);
}
export async function cycleFeed(kind, download, today = new Date().toISOString().slice(0, 10)) {
  const series = async id => monthly(await download('https://fred.stlouisfed.org/graph/fredgraph.csv?id=' + id), today);
  if (kind === 'credit') {
    const spreads = await series('BAMLH0A0HYM2');
    return { source: 'FRED · ICE BofA US HY OAS', series: consecutive([...spreads].map(([month, spread]) => ({ month, spread }))) };
  }
  const [gdp, potential, cpi] = await Promise.all(['GDPC1','GDPPOT','CPIAUCSL'].map(series));
  const rows = [];
  for (const [month, index] of cpi) {
    const prior = cpi.get(shift(month, -12));
    const quarter = shift(month, -((Number(month.slice(5)) - 1) % 3));
    const actual = gdp.get(quarter), trend = potential.get(quarter);
    if (actual > 0 && trend > 0 && prior > 0 && index > 0)
      rows.push({ month, gap: (actual / trend - 1) * 100, inflation: (index / prior - 1) * 100 });
  }
  return { source: 'FRED · quarterly GDP gap / CPI YoY', series: consecutive(rows) };
}
