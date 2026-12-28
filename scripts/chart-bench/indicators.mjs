// node --import ./test/register-tsx.mjs scripts/chart-bench/indicators.mjs [bars]
// Time to calculate each technical study once over the whole history (median of 15), without drawing it.
import { history } from './market.mjs';
import { newIndicator } from '../../src/chart/chartSettings.ts';
import { TECHNICAL_STUDIES } from '../../src/chart/technicalCatalog.ts';
import { calculateTechnical } from '../../src/chart/technicalStudies.ts';
import { kmaSeries, updateRsSeries } from '../../src/chart/studies.ts';
import { sma } from '../../src/chart/calc/ma.ts';

const count = Number(process.argv[2] ?? 750);
const interval = count > 4000 ? '5m' : '1D';
const { bars } = history('AAPL', interval, { bars: count }), benchmark = history('SPY', interval, { bars: count }).bars;
const nothing = { applyOptions() {}, setData() {}, setMarkers() {}, setFills() {} };
const median = run => {
  const times = Array.from({ length: 15 }, () => { const start = performance.now(); run(); return performance.now() - start; });
  return times.sort((a, b) => a - b)[7];
};
const rows = TECHNICAL_STUDIES.filter(({ id }) => !['visibleProfile', 'fixedProfile'].includes(id)).map(({ id }) =>
  [id, median(() => calculateTechnical(newIndicator(id, id), bars, interval, bars, undefined, benchmark, []))]);
rows.push(['rsline', median(() => updateRsSeries({ pane: nothing, line: nothing, first: nothing, second: nothing }, newIndicator('rsline', 'rs').rs, bars, benchmark, '#fff', 1))]);
rows.push(['kma', median(() => kmaSeries(newIndicator('kma', 'k').kma, bars, bars, interval))]);
rows.push(['sma 200', median(() => sma(bars.map(bar => bar.close), 200))]);
console.log(`${bars.length} bars ${interval}, ms:`, rows.sort((a, b) => b[1] - a[1]).map(([id, ms]) => id + ' ' + ms.toFixed(2)).join(' | '));
