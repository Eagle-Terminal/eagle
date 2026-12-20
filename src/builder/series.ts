import { methods, sources, validMetric, type Metric } from './model.ts';
import type { Expr, Output } from './script.ts';
import { runPine } from './pineRuntime.ts';
import { createTaStep } from './pineTa.ts';

export type Bar = { date: string; open: number; close: number; high: number; low: number; volume: number;
  openTime?: number; closeTime?: number; calendar?: 'weekdays' };

type Series = (number | null)[];

function trueRange(bars: readonly Bar[], handleNa: boolean): Series {
  return bars.map(({ high, low }, i) => {
    const previous = bars[i - 1]?.close;
    if (!Number.isFinite(previous)) return handleNa ? finite(high - low) : null;
    return finite(Math.max(high - low, Math.abs(high - previous), Math.abs(low - previous)));
  });
}

const rollingNames = {
  sma: 'ta.sma', pineEma: 'ta.ema', max: 'ta.highest', min: 'ta.lowest',
  rsi: 'ta.rsi', rma: 'ta.rma', change: 'ta.roc', delta: 'ta.change',
} as const;

function rolling(data: Series, method: Metric['method'] | Extract<Expr, { kind: 'call' }>['method'], period: number): Series {
  if (method === 'history') return data.map((_, i) => data[i - period] ?? null);
  if (method === 'value') return data;
  if (method !== 'ema') {
    const step = createTaStep(rollingNames[method], period);
    return data.map(value => {
      const result = step(value, true);
      return result === null ? null : finite(result);
    });
  }
  // A função legada ema começa pela média simples da primeira janela.
  let warmup = createTaStep('ta.sma', period);
  let average: number | null = null;
  return data.map(value => {
    if (value === null) {
      warmup = createTaStep('ta.sma', period);
      return average = null;
    }
    average = average === null ? warmup(value, true) : average + (value - average) * 2 / (period + 1);
    return average;
  });
}

function finite(n: number) {
  return Number.isFinite(n) && Math.abs(n) <= 1e100 ? n : null;
}

function binaryValue(op: Extract<Expr, { kind: 'binary' }>['op'], a: number | null, b: number | null) {
  if (a === null || b === null) return null;
  switch (op) {
    case '+': return finite(a + b);
    case '-': return finite(a - b);
    case '*': return finite(a * b);
    case '/': return b === 0 ? null : finite(a / b);
    case '>': return Number(a > b);
    case '<': return Number(a < b);
    case '>=': return Number(a >= b);
    case '<=': return Number(a <= b);
    case '==': return Number(a === b);
    case '!=': return Number(a !== b);
  }
}

// Uma instância pertence a uma revisão imutável do histórico. Trocar ativo, período
// ou barras cria outra instância. Títulos, cores e zoom não entram na chave.
export function createSeriesCalculator(bars: readonly Bar[]) {
  const cached = new Map<string, Series>();
  const nodeIds = new WeakMap<Series, number>();
  let lastRun: { plan: Extract<Expr, { kind: 'runtime' }>['plan']; output: Series[] } | undefined;
  const maxSlots = 400000;
  let retained = 0, nextId = 0;

  function remember(key: string, compute: () => Series): Series {
    const saved = cached.get(key);
    if (saved) {
      cached.delete(key);
      cached.set(key, saved);
      return saved;
    }
    const result = compute();
    if (result.length <= maxSlots) {
      while (cached.size >= 128 || retained + result.length > maxSlots) {
        const oldest = cached.keys().next().value!;
        retained -= cached.get(oldest)!.length;
        cached.delete(oldest);
      }
      cached.set(key, result);
      retained += result.length;
    }
    return result;
  }

  function id(series: Series) {
    let value = nodeIds.get(series);
    if (value === undefined) nodeIds.set(series, value = ++nextId);
    return value;
  }

  const source = (name: Metric['source']) => remember('source:' + name, () => bars.map(bar => bar[name]));
  const window = (data: Series, method: Parameters<typeof rolling>[1], period: number) =>
    method === 'value' ? data : remember('window:' + id(data) + ':' + method + ':' + period, () => rolling(data, method, period));

  return function evaluateMetric(metric: Output): readonly (number | null)[] {
    if (metric.method !== 'formula') {
      return validMetric(metric) ? window(source(metric.source), metric.method, metric.period) : [];
    }
    const local = new Map<Expr, Series>();
    function evaluate(expr: Expr): Series {
      const saved = local.get(expr);
      if (saved) return saved;
      let result: Series;
      switch (expr.kind) {
        case 'source': result = source(expr.source); break;
        case 'trueRange': result = remember('tr:' + expr.handleNa, () => trueRange(bars, expr.handleNa)); break;
        case 'number': result = remember('number:' + (Object.is(expr.value, -0) ? '-0' : expr.value), () => bars.map(() => finite(expr.value))); break;
        case 'call': result = window(evaluate(expr.arg), expr.method, expr.period); break;
        case 'runtime': {
          if (lastRun?.plan !== expr.plan) lastRun = { plan: expr.plan, output: runPine(expr.plan, bars).series };
          result = lastRun.output[expr.index];
          break;
        }
        case 'binary': {
          const left = evaluate(expr.left), right = evaluate(expr.right);
          result = remember('binary:' + id(left) + ':' + expr.op + ':' + id(right),
            () => left.map((a, i) => binaryValue(expr.op, a, right[i])));
          break;
        }
      }
      local.set(expr, result);
      return result;
    }
    return evaluate(metric.expr);
  };
}

const numeric = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 2 });
export function formatValue(value: number | null | undefined, metric: Output) {
  if (value == null) return '—';
  if (metric.method === 'formula' && metric.widget?.kind === 'status') return value ? metric.widget.yes : metric.widget.no;
  if (metric.method === 'change' || (metric.method === 'formula' && metric.expr.kind === 'call' && metric.expr.method === 'change')) return numeric.format(value) + '%';
  if (metric.method === 'formula') return Math.abs(value) > 1e7 ? value.toExponential(2) : numeric.format(value);
  return metric.source === 'volume' ? compact.format(value) : numeric.format(value);
}

export function metricTitle(metric: Output) {
  if (metric.method === 'formula') return metric.title;
  const name = sources[metric.source];
  if (metric.method === 'value') return name;
  return `${methods[metric.method]} · ${name} · ${metric.period}D`;
}
