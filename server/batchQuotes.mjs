import { planBatchMetrics, projectBatchMetrics } from '../src/eagle/batchMetrics.ts';
import { acceptsQuoteBatch, MAX_QUOTE_SYMBOLS } from '../src/eagle/quoteSpec.ts';
import { isHistorySymbol } from '../src/chart/historyUniverse.ts';

// One calculated row per symbol and completed session. Keep the compact columns,
// not a second daily history for the entire catalog. Private watchlists, filters,
// sorting and pagination stay with the panel, outside the shared service cache.
export function createBatchQuotes({ now, marketOf, sessionOf, stored, load }) {
  const values = new Map(), pending = new Map();
  function remember(key, row) {
    if (!values.has(key) && values.size >= MAX_QUOTE_SYMBOLS) values.delete(values.keys().next().value);
    values.set(key, row);
  }

  async function group(market, symbols, fields, depth, at) {
    const { date, nextChange } = sessionOf(market, at);
    const ready = new Map(), need = [], plans = new Map();
    let loadDepth = 0;
    function project(symbol, bars) {
      // A stale ticker must not participate in a ranking for today.
      if (!bars?.length || new Date(bars.at(-1).time * 1000).toISOString().slice(0,10) !== date) return;
      const previous = values.get(symbol);
      const old = previous?.asOf === date ? previous.values : {};
      const plan = plans.get(symbol);
      const calculated = projectBatchMetrics({ symbol, asOf:date, bars:bars.slice(-plan.bars) }, plan.fields);
      const row = {symbol, asOf:date, values:{ ...old, ...calculated }};
      remember(symbol, row);
      ready.set(symbol, row);
    }
    for (const symbol of symbols) {
      const row = values.get(symbol);
      if (row?.asOf === date && fields.every(key => Object.hasOwn(row.values,key))) {
        ready.set(symbol, row);
        continue;
      }
      // Adding volume to a ranking with a cached 200-day average needs
      // only today's bar. Never recalculate the entire projection for it.
      const plan = row?.asOf === date
        ? planBatchMetrics(fields.filter(key => !Object.hasOwn(row.values, key)))
        : { fields, bars: depth };
      plans.set(symbol, plan);
      const bars = stored(symbol, date, plan.bars);
      if (bars?.length >= plan.bars) project(symbol, bars);
      if (!ready.has(symbol)) {
        need.push(symbol);
        loadDepth = Math.max(loadDepth, plan.bars);
      }
    }
    if (need.length) {
      const key = JSON.stringify([date,need,fields]);
      let job = pending.get(key);
      if (!job) {
        if (pending.size >= 64) throw Error('Quote queue full');
        job = load(market, need, date, loadDepth, at).then(bySymbol => {
          for (const symbol of need) project(symbol, bySymbol.get(symbol));
          return need.map(symbol => ready.get(symbol));
        }).finally(() => pending.delete(key));
        pending.set(key, job);
      }
      try {
        for (const row of await job) if (row) ready.set(row.symbol,row);
      } catch (e) {
        if (!ready.size) throw e;
      }
    }
    const rows = [...ready.values()].map(({symbol,asOf,values}) => ({
      symbol, asOf, values: Object.fromEntries(fields.map(f => [f, values[f] ?? null])),
    }));
    return {rows, ttl:Math.max(0, Math.min(nextChange-now(),rows.length===symbols.length ? Infinity : 30_000))};
  }
  return async function quotes(symbols, fields) {
    if (!acceptsQuoteBatch(symbols,fields) || !symbols.every(isHistorySymbol)) throw Error('Invalid quote batch');
    const plan = planBatchMetrics(fields);
    if (!plan.bars || plan.unsupported.length || plan.profile || plan.bars > 500 || fields.some(f => !plan.fields.includes(f))) throw Error('Unsupported quote columns');
    const groups = new Map(), at = now();
    for (const symbol of [...symbols].sort()) {
      const market = marketOf(symbol);
      if (!groups.has(market)) groups.set(market, []);
      groups.get(market).push(symbol);
    }
    const results = await Promise.allSettled([...groups].map(([m,list])=>group(m,list,[...fields].sort(),plan.bars,at)));
    if (results.every(r=>r.status==='rejected')) throw results[0].reason;
    return {
      rows:results.flatMap(r=>r.status==='fulfilled' ? r.value.rows : []),
      ttl:Math.min(...results.map(r=>r.status==='fulfilled' ? r.value.ttl : 30_000)),
    };
  };
}
