import { PineTa } from '../builder/pineTa.ts';
import type { Bar } from '../builder/series.ts';

type Value = number | null;
type Series = Value[];
type Source = (bar: Bar, index: number) => Value;

function finite(n: number): Value {
  return Number.isFinite(n) && Math.abs(n) <= 1e100 ? n : null;
}

function subtract(a: Value, b: Value): Value {
  return a === null || b === null ? null : finite(a - b);
}

function period(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5000) {
    throw Error('Use um período inteiro de 1 a 5000.');
  }
  return value;
}

function flag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  throw Error('Use true ou false.');
}

function aligned(values: unknown, length: number): readonly unknown[] {
  if (!Array.isArray(values) || values.length !== length) {
    throw Error('A série precisa ter um valor por barra do gráfico.');
  }
  return values;
}

function source(input: unknown, length: number): Source {
  switch (input) {
    case 'open': case 'high': case 'low': case 'close': case 'volume':
      return bar => bar[input];
    case 'hl2': return bar => (bar.high + bar.low) / 2;
    case 'hlc3': return bar => (bar.high + bar.low + bar.close) / 3;
    case 'ohlc4': return bar => (bar.open + bar.high + bar.low + bar.close) / 4;
  }
  if (!Array.isArray(input)) throw Error('Fonte inválida. Use open, high, low, close, volume, hl2, hlc3, ohlc4 ou uma série.');
  const data = aligned(input, length);
  for (const value of data) {
    if (value !== null && (typeof value !== 'number' || finite(value) === null)) {
      throw Error('A série aceita somente números finitos de magnitude até 1e100 ou null.');
    }
  }
  return (_, i) => data[i] as Value;
}

/** Cada chamada processa uma fotografia das barras, sem compartilhar estado com as outras séries. */
export function calculateTechnical(bars: readonly Bar[], method: string, args: readonly unknown[]): Series | [Series, Series] | [Series, Series, Series] {
  if (!Array.isArray(args)) throw Error('Parâmetros inválidos para a série técnica.');
  const [a, b, c, d] = args;
  const name = 'ta.' + method;
  function arity(min: number, max = min) {
    if (args.length < min || args.length > max) throw Error('Confira os parâmetros de ' + name + '.');
  }
  function read(input: unknown = 'close') {
    return source(input, bars.length);
  }
  function run(params: (bar: Bar, index: number) => unknown[], operation = name): Series {
    const ta = new PineTa();
    return bars.map((bar, i) => ta.call(operation, params(bar, i), bar, bars[i - 1], i, operation));
  }
  function tuple(size: 2 | 3, params: (bar: Bar, index: number) => unknown[]): [Series, Series] | [Series, Series, Series] {
    const ta = new PineTa();
    const output: [Series, Series] | [Series, Series, Series] = size === 2 ? [[], []] : [[], [], []];
    for (const [i, bar] of bars.entries()) {
      const sample = ta.tuple(name, params(bar, i), bar, bars[i - 1], i, name);
      output[0].push(sample[0]);
      output[1].push(sample[1]);
      output[2]?.push(sample[2] ?? null);
    }
    return output;
  }

  switch (method) {
    case 'sma': case 'ema': case 'wma': case 'rma': case 'vwma': case 'rsi':
    case 'hma': case 'dev': case 'cmo': case 'range': case 'rising': case 'falling':
    case 'roc': case 'mom': case 'sum': case 'highest': case 'lowest': case 'change': {
      arity(method === 'change' ? 0 : 1, 2);
      const n = period(method === 'change' && a === undefined ? 1 : a);
      // Na API JS, inclusive em highest/lowest, a fonte padrão histórica é close.
      const value = read(b);
      return run((bar, i) => [value(bar, i), n]);
    }
    case 'highestbars': case 'lowestbars': case 'cci': case 'mfi': {
      arity(1, 2);
      const defaultSource = method === 'highestbars' ? 'high' : method === 'lowestbars' ? 'low' : 'hlc3';
      const n = period(a), value = read(b === undefined ? defaultSource : b);
      return run((bar, i) => [value(bar, i), n]);
    }
    case 'swma': {
      arity(0, 1);
      const value = read(a);
      return run((bar, i) => [value(bar, i)]);
    }
    case 'stoch': {
      arity(0, 4);
      const n = period(a === undefined ? 14 : a), value = read(b);
      const high = read(c === undefined ? 'high' : c), low = read(d === undefined ? 'low' : d);
      return run((bar, i) => [value(bar, i), high(bar, i), low(bar, i), n]);
    }
    case 'wpr': {
      arity(0, 1);
      const n = period(a === undefined ? 14 : a);
      return run(() => [n]);
    }
    case 'dmi': {
      arity(0, 2);
      const n = period(a === undefined ? 14 : a), smoothing = period(b === undefined ? 14 : b);
      return tuple(3, () => [n, smoothing]);
    }
    case 'supertrend': {
      arity(0, 2);
      const factor = a === undefined ? 3 : a, n = period(b === undefined ? 10 : b);
      if (typeof factor !== 'number' || finite(factor) === null) throw Error('Use um fator numérico finito.');
      return tuple(2, () => [factor, n]);
    }
    case 'kc': case 'kcw': {
      arity(0, 4);
      const n = period(a === undefined ? 20 : a), mult = b === undefined ? 2 : b, value = read(c);
      if (typeof mult !== 'number' || finite(mult) === null) throw Error('Use um multiplicador numérico finito.');
      const useTrueRange = d === undefined || flag(d);
      const params = (bar: Bar, i: number) => [value(bar, i), n, mult, useTrueRange];
      return method === 'kc' ? tuple(3, params) : run(params);
    }
    case 'variance': case 'stdev': {
      arity(1, 3);
      const n = period(a), value = read(b), biased = c === undefined || flag(c);
      return run((bar, i) => [value(bar, i), n, biased]);
    }
    case 'linreg': {
      arity(1, 3);
      const n = period(a), offset = b === undefined ? 0 : b, value = read(c);
      if (n < 2 || !Number.isSafeInteger(offset)) throw Error('Use período de pelo menos 2 e deslocamento inteiro em ta.linreg.');
      return run((bar, i) => [value(bar, i), n, offset]);
    }
    case 'correlation': {
      arity(3);
      const n = period(a), x = source(b, bars.length), y = source(c, bars.length);
      return run((bar, i) => [x(bar, i), y(bar, i), n]);
    }
    case 'atr': {
      arity(1);
      const n = period(a);
      return run(() => [n]);
    }
    case 'tr': {
      arity(0, 1);
      const fallback = a !== undefined && flag(a);
      return run(() => [fallback]);
    }
    case 'pivothigh': case 'pivotlow': {
      arity(2, 3);
      const left = period(a), right = period(b);
      if (left + right + 1 > 5000) throw Error('A janela do pivô pode ter até 5000 barras, incluindo a central.');
      const value = read(c === undefined ? (method === 'pivothigh' ? 'high' : 'low') : c);
      return run((bar, i) => [value(bar, i), left, right]);
    }
    case 'cross': case 'crossover': case 'crossunder': {
      arity(2);
      function operand(input: unknown): Source {
        if (typeof input === 'number' && finite(input) !== null) return () => input;
        return source(input, bars.length);
      }
      const x = operand(a), y = operand(b);
      return run((bar, i) => [x(bar, i), y(bar, i)]);
    }
    case 'obv': {
      arity(0);
      let total = 0;
      return bars.map(({ close, volume }, i) => {
        if (i) total += Math.sign(close - bars[i - 1].close) * volume;
        return finite(total);
      });
    }
    case 'cum': {
      arity(0, 1);
      const value = read(a);
      let total: Value = 0;
      return bars.map((bar, i) => {
        const x = value(bar, i);
        if (x === null) return null;
        total = finite((total ?? 0) + x);
        return total;
      });
    }
    case 'barssince': case 'valuewhen': {
      arity(1, method === 'valuewhen' ? 3 : 1);
      const condition = aligned(a, bars.length);
      const value = read(b), occurrence = c === undefined ? 0 : c;
      if (typeof occurrence !== 'number' || !Number.isInteger(occurrence) || occurrence < 0 || occurrence > 5000) {
        throw Error('Use uma ocorrência inteira de 0 a 5000.');
      }
      const history: Series = [];
      let last: number | null = null;
      return bars.map((bar, i) => {
        if (condition[i] !== null && flag(condition[i])) {
          last = i;
          if (method === 'valuewhen') history.push(value(bar, i));
        }
        if (method === 'barssince') return last === null ? null : i - last;
        return history.at(-1 - occurrence) ?? null;
      });
    }
    case 'macd': {
      arity(0, 4);
      const fast = period(a === undefined ? 12 : a), slow = period(b === undefined ? 26 : b);
      const smoothing = period(c === undefined ? 9 : c), value = read(d);
      const ema = (n: number) => run((bar, i) => [value(bar, i), n], 'ta.ema');
      const quick = ema(fast), long = ema(slow);
      const line = quick.map((x, i) => subtract(x, long[i]));
      const signal = run((_, i) => [line[i], smoothing], 'ta.ema');
      return [line, signal, line.map((x, i) => subtract(x, signal[i]))];
    }
    case 'bb': case 'bbw': {
      arity(0, 3);
      const n = period(a === undefined ? 20 : a), mult = b === undefined ? 2 : b, value = read(c);
      if (typeof mult !== 'number' || finite(mult) === null) throw Error('Use um multiplicador numérico finito nas bandas.');
      const params = (bar: Bar, i: number) => [value(bar, i), n];
      const basis = run(params, 'ta.sma'), dev = run(params, 'ta.stdev');
      const upper: Series = [], lower: Series = [];
      for (const [i, mean] of basis.entries()) {
        const sd = dev[i], width = sd === null ? null : finite(sd * mult);
        upper.push(mean === null || width === null ? null : finite(mean + width));
        lower.push(mean === null || width === null ? null : finite(mean - width));
      }
      if (method === 'bb') return [basis, upper, lower];
      return basis.map((mean, i) => {
        const width = subtract(upper[i], lower[i]);
        return !mean || width === null ? null : finite(width / mean);
      });
    }
    default: throw Error('Função técnica desconhecida.');
  }
}
