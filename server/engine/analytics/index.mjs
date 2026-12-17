import { createMetricEvaluator } from '../../../src/metrics/evaluate.ts';
import { metricById } from '../../../src/metrics/catalog.ts';
export const FORMULA_VERSION = 'catalog-v1';

// One evaluator per immutable input set; memoized by canonical identity, cutoff, window, and content version.
// Missing profile/intraday/universe inputs remain missing; neither ratings nor fundamentals are fabricated.
export function createAnalytics({ maxEntries = 256 } = {}) {
  const cache = new Map();
  let evaluated = 0, hits = 0;
  function evaluate(row, benchmark, ids) {
    if (!row.version || !row.bars.length) return {};
    const usableBenchmark = benchmark?.asOf === row.asOf && ['ready', 'short'].includes(benchmark.state) ? benchmark : undefined;
    const key = JSON.stringify([FORMULA_VERSION, row.symbol, row.asOf, row.depth, row.version, usableBenchmark?.version]);
    let entry = cache.get(key);
    if (!entry) {
      entry = { evaluate: createMetricEvaluator({ symbol: row.symbol, asOf: row.asOf, bars: row.bars,
        benchmark: usableBenchmark?.bars, profile: { benchmarkId: 'SPY', regularClosed: true } }), values: new Map() };
      if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
      cache.set(key, entry);
    } else {
      hits++; cache.delete(key); cache.set(key, entry);
    }
    return Object.fromEntries([...new Set(ids)].filter(id => metricById.has(id)).flatMap(id => {
      if (!entry.values.has(id)) { entry.values.set(id, entry.evaluate(id)); evaluated++; }
      const value = entry.values.get(id);
      return value === undefined ? [] : [[id, value]];
    }));
  }
  return { evaluate, stats: () => ({ entries: cache.size, evaluated, hits, formulaVersion: FORMULA_VERSION }) };
}
