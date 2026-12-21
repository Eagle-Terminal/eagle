import { createTaStep } from '../builder/pineTa.ts';
import type { Bar } from '../builder/series.ts';
import type { Context, Inputs, Register } from './extension.ts';

export const priceInputs: Inputs = {
  totalVolume: 'number', livePrice: 'number', regularVolumeSoFar: 'number', regularVolumeFractions: 'series',
  projectedWeeklyVolume: 'number', sharesFloatHistory: 'series',
  preMarketOpen: 'number', preMarketHigh: 'number', preMarketLow: 'number', preMarketLast: 'number', preMarketVolume: 'number',
  postMarketOpen: 'number', postMarketHigh: 'number', postMarketLow: 'number', postMarketLast: 'number', postMarketVolume: 'number',
  okWedgePop: 'flag', shortStroke: 'flag',
};

type Bars = readonly Bar[];
const flag = { unit: '1/0' };
const pct = { unit: '%' };
const day = 86400000;

const ratio = (value: number | null, base: number | null, factor = 1) =>
  value !== null && base !== null && base > 0 ? factor * value / base : null;
const change = (value: number, base: number) => base ? 100 * (value - base) / Math.abs(base) : null;
const average = (a: readonly number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const midpoint = (b: Bar) => (b.open + b.close) / 2;
const top = (b: Bar) => Math.max(b.open, b.close);
const bottom = (b: Bar) => Math.min(b.open, b.close);
const body = (b: Bar) => Math.abs(b.close - b.open);
const range = (b: Bar) => b.high - b.low;
const long = (b: Bar) => body(b) >= 0.6 * range(b);
const short = (b: Bar) => body(b) <= 0.3 * range(b);
const doji = (b: Bar) => body(b) <= 0.1 * range(b);
const up = (b: Bar) => b.close > b.open;
const down = (b: Bar) => b.close < b.open;
const utcDay = (b: Bar) => Math.floor((b.openTime ?? NaN) / day) * day;

// Não reutilize pré/pós ou dados de fluxo de um pregão em outro.
function sameSession(ctx: Context) {
  const b = 'bars' in ctx.source ? ctx.source.bars.at(-1) : undefined;
  const intraday = /^\d+$/.test(ctx.metrics.period) && +ctx.metrics.period < 1440;
  if (!intraday && ctx.metrics.period !== 'D') return false;
  return !!ctx.asOf && !!b && Date.parse(ctx.asOf) === utcDay(b);
}

function sessionNumber(ctx: Context, key: string, allowZero = false) {
  const v = ctx.num(key);
  return sameSession(ctx) && v !== null && (allowZero ? v >= 0 : v > 0) ? v : null;
}

function projected(ctx: Context, n: number) {
  const current = sessionNumber(ctx, 'regularVolumeSoFar', true);
  if (current === null) return null;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const fraction = ctx.num('regularVolumeFractions', i);
    if (fraction === null || fraction < 0 || fraction > 1) return null;
    sum += fraction;
  }
  return ratio(current, sum / n);
}

function avgTurnover(ctx: Context, n: number) {
  const bars = ctx.metrics.daily;
  if (!sameSession(ctx) || bars.length <= n) return null;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const turnover = ratio(bars.at(-2 - i)!.volume, ctx.num('sharesFloatHistory', i), 100);
    if (turnover === null) return null;
    total += turnover;
  }
  return total / n;
}

// Os rótulos dd/mm não carregam o ano. A correspondência usa o instante UTC da barra.
function since(ctx: Context, key: 'ipoDate' | 'lastEarningsDate'): Bars {
  const event = ctx.text(key);
  if (!event || !ctx.asOf || event > ctx.asOf) return [];
  const start = Date.parse(event), bars = ctx.metrics.daily;
  const i = bars.findIndex(b => utcDay(b) === start);
  if (i < 0) return [];
  for (let j = i + 1; j < bars.length; j++) if (!(utcDay(bars[j]) > utcDay(bars[j - 1]))) return [];
  return bars.slice(i);
}

function greenLine(ctx: Context) {
  const bars = since(ctx, 'ipoDate');
  if (bars.length < 2) return null;
  const prev = bars.at(-2)!, cur = bars.at(-1)!;
  let peak = bars[0];
  for (let i = 1; i < bars.length - 1; i++) if (bars[i].high > peak.high) peak = bars[i];
  const months = (b: Bar) => {
    const d = new Date(utcDay(b));
    return 12 * d.getUTCFullYear() + d.getUTCMonth();
  };
  return Number(months(cur) - months(peak) >= 4 && prev.close <= peak.high && cur.close > peak.high);
}

function extraSession(ctx: Context, prefix: string, name: string) {
  const volume = ctx.num(prefix + 'Volume');
  if (volume !== null && volume <= 0) return null;
  return sessionNumber(ctx, prefix + name);
}

const sessions: Register = add => {
  for (const [prefix, start, label, reference] of [
    ['preMarket', 20711, 'pré-mercado', 'anterior'], ['postMarket', 20723, 'pós-mercado', 'do dia'],
  ] as const) {
    for (const [i, [name, title]] of [
      ['Last', 'Último negócio'], ['Open', 'Abertura'], ['High', 'Máxima'], ['Low', 'Mínima'], ['Volume', 'Volume'],
    ].entries()) {
      add(start + i, prefix + name, title + ' do ' + label + ' no dia da última barra diária ou intradiária. Insumo ' + prefix + name + '.',
        ctx => extraSession(ctx, prefix, name), { mode: 'input' });
    }
    for (const [i, suffix, field, title] of [[5, 'Change', 'Last', 'Último negócio'], [7, 'Gap', 'Open', 'Abertura']] as const) {
      for (const percent of [false, true]) {
        add(start + i + Number(percent), prefix + suffix + (percent ? 'Pct' : ''),
          title + ' do ' + label + ' em relação ao fechamento regular ' + reference + (percent ? ' em %.' : ' em valor absoluto.'),
          ctx => {
            const base = ctx.metrics.daily.at(prefix === 'preMarket' ? -2 : -1)?.close;
            const value = extraSession(ctx, prefix, field);
            if (value === null || base === undefined) return null;
            return percent ? change(value, base) : value - base;
          }, percent ? pct : {});
      }
    }
    for (const [i, n] of [20, 50].entries()) {
      add(start + 9 + i, prefix + 'VolumeVs' + n + 'd',
        'Variação do volume do ' + label + ' contra a média dos ' + n + ' pregões regulares anteriores.',
        ctx => {
          const v = extraSession(ctx, prefix, 'Volume');
          return v === null ? null : change(v, ctx.metrics.volume(n, false, 'average'));
        }, pct);
    }
    add(start + 11, prefix + 'VolumeVsFloat', 'Volume do ' + label + ' como percentual do float do dia.',
      ctx => ratio(extraSession(ctx, prefix, 'Volume'), ctx.num('sharesFloat'), 100), pct);
  }
};

const priceVolume: Register = add => {
  add(20001, 'totalVolume', 'Volume agregado do dia fornecido em totalVolume, incluindo pré, regular e pós sem duplicatas.',
    ctx => sessionNumber(ctx, 'totalVolume', true), { mode: 'input' });
  add(20021, 'livePrice', 'Cotação do dia informada em livePrice. Um arquivo é uma fotografia sem atualização automática.',
    ctx => sessionNumber(ctx, 'livePrice'), { mode: 'input' });
  for (const [i, n] of [20, 50].entries()) {
    add(20407 + i, 'projectedVolume' + n + 'd',
      'Volume regular acumulado dividido pela fração média negociada até o mesmo minuto nos ' + n + ' pregões anteriores.',
      ctx => projected(ctx, n));
    add(20481 + i, 'avgFloatTurnover' + n + 'd',
      'Média do giro em % dos ' + n + ' pregões anteriores. Usa sharesFloatHistory na data de cada volume.',
      ctx => avgTurnover(ctx, n), pct);
  }
  for (const [id, key, suffix, label] of [
    [20411, 'lastEarningsDate', 'LastEarnings', 'da última divulgação'], [20412, 'ipoDate', 'Ipo', 'do IPO'],
  ] as const) {
    add(id, 'changePctFrom' + suffix, 'Retorno desde o fechamento do pregão ' + label + '. Exige barra nessa data.',
      ctx => {
        const bars = since(ctx, key);
        return bars.length ? change(bars.at(-1)!.close, bars[0].close) : null;
      }, pct);
  }
  for (const [i, field, suffix, title] of [[0, 'high', 'High', 'máxima'], [1, 'low', 'Low', 'mínima']] as const) {
    const extreme = (ctx: Context) => {
      const bars = since(ctx, 'ipoDate');
      if (!bars.length) return null;
      let value = bars[0][field];
      for (const b of bars) value = i === 0 ? Math.max(value, b.high) : Math.min(value, b.low);
      return value;
    };
    add(20437 + i, 'allTime' + suffix, 'Valor da ' + title + ' diária desde a sessão do IPO, inclusive.', extreme);
    add(20433 + i, 'atAllTime' + suffix + 'Today', '1 se o pregão toca a ' + title + ' histórica desde o IPO.',
      ctx => {
        const level = extreme(ctx);
        return level === null ? null : Number(ctx.metrics.daily.at(-1)![field] === level);
      }, flag);
    add(20435 + i, 'pctOffAllTime' + suffix, 'Variação do fechamento em relação à ' + title + ' desde o IPO.',
      ctx => {
        const level = extreme(ctx);
        return level === null ? null : change(ctx.metrics.daily.at(-1)!.close, level);
      }, pct);
  }
  for (const [id, name, label] of [[20464, 'hvle', 'desde a última divulgação'], [20466, 'hvipo', 'após o IPO, excluindo o primeiro pregão'],
    [20467, 'hve', 'desde o IPO, incluindo o primeiro pregão']] as const) {
    add(id, name, '1 se o volume de hoje atinge o maior valor ' + label + '.', ctx => {
      const bars = since(ctx, id === 20464 ? 'lastEarningsDate' : 'ipoDate').slice(id === 20466 ? 1 : 0);
      return bars.length ? Number(bars.every(b => b.volume <= bars.at(-1)!.volume)) : null;
    }, flag);
  }
  add(20479, 'floatTurnover', 'Volume regular do pregão como percentual do float atual.',
    ctx => sameSession(ctx) ? ratio(ctx.metrics.daily.at(-1)?.volume ?? null, ctx.num('sharesFloat'), 100) : null, pct);
  add(20480, 'floatPctOutstanding', 'Float como percentual do total de ações em circulação na mesma data.',
    ctx => {
      const count = ctx.num('sharesFloat');
      return count !== null && count >= 0 ? ratio(count, ctx.num('sharesOutstanding'), 100) : null;
    }, pct);
};

function pocketPivot(bars: Bars) {
  if (bars.length < 12) return null;
  let max = -1;
  for (let i = bars.length - 11; i < bars.length - 1; i++) {
    if (bars[i].close < bars[i - 1].close) max = Math.max(max, bars[i].volume);
  }
  const last = bars.at(-1)!;
  return max < 0 ? null : Number(last.close > bars.at(-2)!.close && last.volume > 1.2 * max);
}

function slingshot(bars: Bars) {
  if (bars.length < 5) return null;
  const step = createTaStep('ta.ema', 4);
  let current = NaN, previous = NaN;
  for (const b of bars) {
    previous = current;
    current = step(b.high, true) ?? NaN;
  }
  return Number(bars.at(-1)!.close > current && bars.at(-2)!.close <= previous);
}

function highTightFlag(bars: Bars) {
  // Um positivo requer somente uma combinação. Para concluir que nenhuma
  // combinação satisfaz o critério precisamos das duas janelas máximas.
  for (let n = 15; n <= 25; n++) {
    const index = bars.length - n - 1;
    if (index < 14) break;
    const peak = bars[index].high;
    if (peak <= 0 || !bars.slice(index + 1).every(b => b.high <= peak && b.low >= 0.75 * peak)) continue;
    let low = Infinity;
    for (let j = index; j >= Math.max(0, index - 39); j--) {
      if (bars[j].high > peak || bars[j].low <= 0) break;
      low = Math.min(low, bars[j].low);
      if (index - j + 1 >= 15 && peak >= 1.9 * low) return 1;
    }
  }
  return bars.length < 65 ? null : 0;
}

function ants(bars: Bars) {
  if (bars.length < 30) return null;
  let advances = 0, recent = 0, earlier = 0;
  for (let i = bars.length - 15; i < bars.length; i++) {
    advances += Number(bars[i].close > bars[i - 1].close);
    recent += bars[i].volume;
    earlier += bars[i - 15].volume;
  }
  const start = bars.at(-16)!.close;
  if (start <= 0 || earlier <= 0) return null;
  return Number(advances >= 12 && bars.at(-1)!.close >= 1.2 * start && recent >= 1.2 * earlier);
}

function powerTrend(bars: Bars) {
  if (bars.length < 54) return null;
  const ema = createTaStep('ta.ema', 21), sma = createTaStep('ta.sma', 50), high = createTaStep('ta.highest', 63);
  let active = false, aboveEma = 0, emaAbove = 0, previous = NaN;
  for (const [i, b] of bars.entries()) {
    const fast = ema(b.close, true) ?? NaN, slow = sma(b.close, true) ?? NaN;
    const peak = high(b.high, true);
    aboveEma = b.low > fast ? aboveEma + 1 : 0;
    emaAbove = fast > slow ? emaAbove + 1 : 0;
    if (active) {
      if (fast < slow || (b.close < slow && peak !== null && b.close <= 0.9 * peak)) active = false;
    } else if (aboveEma >= 10 && emaAbove >= 5 && slow > previous && b.close > bars[i - 1].close) {
      active = true;
    }
    previous = slow;
  }
  return Number(active);
}

function cluster(bars: readonly Pick<Bar, 'close'>[], periods: number[]) {
  if (bars.length < Math.max(...periods)) return null;
  const values = periods.map(n => average(bars.slice(-n).map(b => b.close)));
  return { low: Math.min(...values), high: Math.max(...values) };
}

function launchPad(bars: readonly Pick<Bar, 'close'>[], weekly: boolean) {
  const values = cluster(bars, weekly ? [10, 30, 40] : [10, 21, 50]);
  if (!values || values.low <= 0) return null;
  return Number(values.high <= 1.06 * values.low && bars.at(-1)!.close >= values.high);
}

function linearity(bars: Bars) {
  const closes = bars.slice(-20).map(b => b.close);
  if (closes.length < 20 || closes.some(c => c <= 0)) return null;
  const log = closes.map(Math.log), center = average(log);
  let xy = 0, xx = 0, yy = 0;
  for (const [i, value] of log.entries()) {
    const x = i - 9.5, y = value - center;
    xy += x * y;
    xx += x * x;
    yy += y * y;
  }
  return yy > 0 && closes.some(c => c !== closes[0]) ? Math.min(1, xy * xy / (xx * yy)) : null;
}

function sigmaSpike(bars: Bars) {
  if (bars.length < 22) return null;
  const returns = [];
  for (let i = bars.length - 21; i < bars.length; i++) {
    const r = change(bars[i].close, bars[i - 1].close);
    if (r === null) return null;
    returns.push(r);
  }
  const last = returns.pop()!, center = average(returns);
  return ratio(last - center, Math.sqrt(average(returns.map(r => (r - center) ** 2))));
}

const signals: Register = add => {
  add(20520, 'pocketPivot', 'Aproximação Lab. Alta com volume acima de 1,2 × o maior volume de baixa nos 10 dias anteriores. Exige uma baixa.',
    c => pocketPivot(c.metrics.daily), flag);
  add(20521, 'volumeDryUp', 'Aproximação Lab. Volume menor que todos os volumes dos 10 pregões anteriores.', c => {
    const bars = c.metrics.daily;
    return bars.length < 11 ? null : Number(bars.slice(-11, -1).every(b => b.volume > bars.at(-1)!.volume));
  }, flag);
  add(20522, 'slingshot', 'Aproximação Lab. O fechamento cruza a EMA de quatro máximas diárias para cima.',
    c => slingshot(c.metrics.daily), flag);
  add(20525, 'fiveWeeksUp', 'Regra Eagle. Cinco altas consecutivas nos seis últimos fechamentos semanais encerrados.',
    c => c.metrics.weeklySignal(false), flag);
  add(20526, 'highTightFlag', 'Aproximação Lab. Alta de 90% em 15 a 40 dias e 15 a 25 dias sem superar o pico ou recuar mais de 25%.',
    c => highTightFlag(c.metrics.daily), flag);
  add(20527, 'ants', 'Aproximação Lab. 12 altas em 15 dias, ganho de pelo menos 20% e volume médio 20% maior que nos 15 dias anteriores.',
    c => ants(c.metrics.daily), flag);
  add(20528, 'powerTrend', 'Aproximação Lab. Mínimas acima da EMA21 por 10 dias, EMA21 acima da SMA50 por 5, SMA50 e preço subindo. Saída por perda da tendência.',
    c => powerTrend(c.metrics.daily), flag);
  add(20529, 'powerOfThree', 'Aproximação Lab. Abre abaixo das SMA10, 21 e 50, fecha acima das três com volume crescente.', c => {
    const bars = c.metrics.daily, values = cluster(bars, [10, 21, 50]);
    if (!values) return null;
    const current = bars.at(-1)!;
    return Number(current.open < values.low && current.close > values.high && current.volume > bars.at(-2)!.volume);
  }, flag);
  add(20530, 'launchPad', 'Aproximação Lab. SMA10, 21 e 50 diárias a até 6% entre si e fechamento igual ou superior à maior.',
    c => launchPad(c.metrics.daily, false), flag);
  add(20531, 'weeklyLaunchPad', 'Aproximação Lab. SMA10, 30 e 40 semanais a até 6% entre si e fechamento igual ou superior à maior. Inclui semana em formação.',
    c => launchPad('weeks' in c.source ? c.source.weeks : c.metrics.series('W'), true), flag);
  for (const [id, key] of [[20532, 'okWedgePop'], [20610, 'shortStroke']] as const) {
    add(id, key, 'Sinal diário do fornecedor em ' + key + '. O Eagle usa o valor informado e retorna null quando ausente.',
      c => sameSession(c) ? c.num(key) : null, { ...flag, mode: 'provider' });
  }
  add(20533, 'greenLineBreakout', 'Aproximação Lab. Fechamento rompe máxima histórica formada há pelo menos quatro meses de calendário. Exige histórico do IPO.',
    greenLine, flag);
  add(20534, 'linearity', 'Regra Eagle. R² do logaritmo dos 20 fechamentos diários em função do índice do pregão.',
    c => linearity(c.metrics.daily));
  add(20554, 'sigmaSpike', 'Regra Eagle. Retorno diário padronizado pela média e desvio populacional dos 20 retornos anteriores.',
    c => sigmaSpike(c.metrics.daily), { unit: 'σ' });
  add(20589, 'rsPhase', 'Regra Eagle. Sinais do retorno do preço relativo a SPY e do próprio ativo em 21 pregões alinhados. Exemplo RS+ / P- e 0 para empate.',
    c => {
      const pairs = c.metrics.relative();
      if (pairs.length < 22) return null;
      const sign = (n: number) => n > 0 ? '+' : n < 0 ? '-' : '0';
      return 'RS' + sign(pairs.at(-1)!.value - pairs.at(-22)!.value) + ' / P' + sign(pairs.at(-1)!.close - pairs.at(-22)!.close);
    }, { type: 'string' });
};

function strike(bars: Bars, bullish: boolean) {
  const [a, b, c, d] = bars;
  return bullish
    ? up(a) && up(b) && up(c) && a.close < b.close && b.close < c.close && d.open > c.close && d.close < a.open
    : down(a) && down(b) && down(c) && a.close > b.close && b.close > c.close && d.open < c.close && d.close > a.open;
}

function soldiers(bars: Bars, bullish: boolean) {
  return bars.every((b, i) => {
    const prev = bars[i - 1];
    if (!long(b) || (i && (b.open < bottom(prev) || b.open > top(prev)))) return false;
    return bullish ? up(b) && b.high - b.close <= range(b) / 4 && (!i || b.close > prev.close)
      : down(b) && b.close - b.low <= range(b) / 4 && (!i || b.close < prev.close);
  });
}

function hammer(b: Bar, inverted: boolean) {
  const lower = bottom(b) - b.low, upper = b.high - top(b);
  if (!body(b)) return false;
  return inverted ? upper >= 2 * body(b) && lower <= body(b) / 4 : lower >= 2 * body(b) && upper <= body(b) / 4;
}

const candles: Register = add => {
  // O contexto direcional usa cinco retornos encerrados ANTES da primeira vela.
  function candle(id: number, key: string, n: number, rule: string, check: (bars: Bars) => boolean, trend?: 'alta' | 'baixa') {
    add(id, key, 'Regra Eagle em barras diárias. ' + rule + (trend ? ' Após ' + trend + ' em cinco pregões.' : ''), c => {
      const bars = c.metrics.daily;
      if (bars.length < n + (trend ? 6 : 0)) return null;
      const pattern = bars.slice(-n);
      if (pattern.some(b => !(range(b) > 0))) return null;
      if (trend) {
        const move = bars.at(-n - 1)!.close - bars.at(-n - 6)!.close;
        if (trend === 'alta' ? move <= 0 : move >= 0) return 0;
      }
      return Number(check(pattern));
    }, flag);
  }
  candle(20511, 'wickPlay', 2, 'Aproximação Lab. Faixa inteiramente dentro do pavio superior anterior.',
    ([a,b]) => b.low > top(a) && b.high < a.high);
  candle(20512, 'inTheWick', 2, 'Aproximação Lab. Abertura abaixo da máxima anterior e mínima acima do corpo anterior.',
    ([a,b]) => b.open < a.high && b.low > top(a));
  candle(20513, 'threeLineStrikeBearish', 4, 'Três quedas progressivas e uma alta que cobre os três corpos.', b => strike(b, false));
  candle(20514, 'threeLineStrikeBullish', 4, 'Três altas progressivas e uma queda que cobre os três corpos.', b => strike(b, true));
  candle(20515, 'threeBarBreak', 4, 'Fechamento supera as três máximas anteriores.',
    ([a,b,c,d]) => d.close > Math.max(a.high,b.high,c.high));
  candle(20516, 'bullishReversalBar', 2, 'Nova mínima e alta com fechamento na metade superior da faixa.',
    ([a,b]) => b.low < a.low && up(b) && b.close >= (b.low + b.high) / 2);
  candle(20517, 'upsideReversal', 2, 'Mínima inferior e fechamento superior aos anteriores.',
    ([a,b]) => b.low < a.low && b.close > a.close);
  candle(20518, 'oopsReversal', 2, 'Abre abaixo da mínima anterior e fecha acima dela.',
    ([a,b]) => b.open < a.low && b.close > a.low);
  candle(20519, 'keyReversalBar', 2, 'Nova mínima com fechamento acima da máxima anterior ou o inverso.',
    ([a,b]) => (b.low < a.low && b.close > a.high) || (b.high > a.high && b.close < a.low));
  candle(20523, 'miniCoil', 3, 'Duas faixas consecutivas estritamente internas à faixa que as precedeu.',
    ([a,b,c]) => Math.max(b.high, c.high) < a.high && Math.min(b.low, c.low) > a.low);
  candle(20535, 'doji', 1, 'Corpo de até 10% da faixa.', ([a]) => doji(a));
  candle(20536, 'morningStar', 3, 'Queda longa, corpo curto abaixo do primeiro e alta além do meio do primeiro corpo.',
    ([a,b,c]) => down(a) && long(a) && short(b) && top(b) < bottom(a) && up(c) && c.close > midpoint(a));
  candle(20537, 'eveningStar', 3, 'Alta longa, corpo curto acima do primeiro e queda além do meio do primeiro corpo.',
    ([a,b,c]) => up(a) && long(a) && short(b) && bottom(b) > top(a) && down(c) && c.close < midpoint(a));
  const upper = 'Pavio superior ≥ 2 corpos e inferior ≤ ¼ do corpo.';
  const lower = 'Pavio inferior ≥ 2 corpos e superior ≤ ¼ do corpo.';
  candle(20538, 'shootingStar', 1, upper, ([a]) => hammer(a, true), 'alta');
  candle(20539, 'hammer', 1, lower, ([a]) => hammer(a, false), 'baixa');
  candle(20540, 'invertedHammer', 1, upper, ([a]) => hammer(a, true), 'baixa');
  candle(20548, 'hangingMan', 1, lower, ([a]) => hammer(a, false), 'alta');
  for (const [i, key, trend, label, first, second] of [
    [0, 'bearish', 'alta', 'baixa', up, down], [1, 'bullish', 'baixa', 'alta', down, up],
  ] as const) {
    candle(20541 + i, key + 'Harami', 2, 'Corpo curto de ' + label + ' contido no anterior longo e oposto.',
      ([a,b]) => first(a) && second(b) && long(a) && short(b) && top(b) < top(a) && bottom(b) > bottom(a), trend);
    candle(20543 + i, key + 'Engulfing', 2, 'Corpo de ' + label + ' cobre o anterior de sentido oposto.',
      ([a,b]) => first(a) && second(b) && bottom(b) <= bottom(a) && top(b) >= top(a), trend);
    candle(20545 + i, key + 'Kicker', 2, 'Corpo de ' + label + ' separado do anterior de sentido oposto por gap.',
      ([a,b]) => first(a) && second(b) && (i ? bottom(b) > top(a) : top(b) < bottom(a)));
  }
  candle(20547, 'piercingLine', 2, 'Após queda longa, abre abaixo da mínima e fecha na metade superior do corpo anterior.',
    ([a,b]) => down(a) && long(a) && b.open < a.low && b.close > midpoint(a) && b.close < a.open, 'baixa');
  candle(20549, 'darkCloudCover', 2, 'Após alta longa, abre acima da máxima e fecha na metade inferior do corpo anterior.',
    ([a,b]) => up(a) && long(a) && b.open > a.high && b.close < midpoint(a) && b.close > a.open, 'alta');
  candle(20550, 'gravestoneDoji', 1, 'Doji com pavio inferior de até 10% da faixa.',
    ([a]) => doji(a) && bottom(a) - a.low <= range(a) / 10);
  candle(20552, 'dragonflyDoji', 1, 'Doji com pavio superior de até 10% da faixa.',
    ([a]) => doji(a) && a.high - top(a) <= range(a) / 10);
  candle(20551, 'threeBlackCrows', 3, 'Três quedas longas progressivas, fechamento no quarto inferior e abertura no corpo anterior.',
    b => soldiers(b, false));
  candle(20553, 'threeWhiteSoldiers', 3, 'Três altas longas progressivas, fechamento no quarto superior e abertura no corpo anterior.',
    b => soldiers(b, true));
};

// Critérios Eagle para as referências MarketSurge. A janela não incorpora
// a barra de hoje. Cada true range exige também o fechamento anterior.
function priorAtr(bars: Bars, n: number, asPercent: boolean) {
  if (bars.length < n + 2) return null;
  let sum = 0;
  for (let i = bars.length - n - 1; i < bars.length - 1; i++) {
    const b = bars[i], prev = bars[i - 1].close;
    sum += Math.max(b.high, prev) - Math.min(b.low, prev);
  }
  return asPercent ? ratio(sum / n, bars.at(-2)!.close, 100) : sum / n;
}

const variants: Register = add => {
  for (const [i, n] of [3, 5, 20, 50, 200].entries()) {
    add(20570 + i, 'sma' + n + 'SlopePct', 'Regra Eagle. Variação da SMA' + n + ' diária em relação a ontem.',
      c => c.metrics.slope(n, false), pct);
    add(20575 + i, 'sma' + n + 'SlopeAdr', 'Regra Eagle. Diferença da SMA' + n + ' diária contra ontem, dividida pelo ADR20.',
      c => c.metrics.slope(n, true), { unit: '×' });
  }
  for (const [id, key, label, side] of [[20608, 'Lower', 'inferior', -1], [20609, 'Upper', 'superior', 1]] as const) {
    add(id, 'pctFrom' + key + 'Bb', 'Regra Eagle. Variação contra a banda ' + label + ' de Bollinger de 20 pregões e dois desvios populacionais.',
      c => c.metrics.bollinger(side), pct);
  }
  for (const [i, method, suffix, label] of [[0, 'atr', 'Atr', 'ATR14'], [1, 'adr', 'Adr', 'ADR20']] as const) {
    add(20611 + i, method + 'PctFromLow', 'Regra Eagle. Fechamento menos mínima diária, em % do ' + label + '.',
      c => c.metrics.distance(method, 'low'), pct);
    add(20614 + i, 'previousRangePct' + suffix, 'Regra Eagle. Faixa de ontem em % do ' + label + ' de ontem.',
      c => c.metrics.previousRange(method, true), pct);
  }
  add(20613, 'atrPctFromOpen', 'Regra Eagle. Fechamento menos abertura diária, em % do ATR14.',
    c => c.metrics.distance('atr', 'open'), pct);
  add('MS-092', 'msVolumeChange50d', 'Regra Eagle. Variação do volume contra a média dos 50 dias anteriores. Com regularVolumeSoFar exige a projeção de 50 dias.',
    c => {
      if (c.num('regularVolumeSoFar') === null) return c.metrics.volume(50, false, 'vs');
      const v = projected(c, 50);
      return v === null ? null : change(v, c.metrics.volume(50, false, 'average'));
    }, pct);
  add('MS-093', 'msVolumeChange10w', 'Regra Eagle. Variação do volume semanal contra as 10 semanas anteriores. Usa projectedWeeklyVolume quando disponível, senão volume observado.',
    c => {
      if (c.num('projectedWeeklyVolume') === null) return c.metrics.volume(10, true, 'vs');
      const v = sessionNumber(c, 'projectedWeeklyVolume', true);
      return v === null ? null : change(v, c.metrics.volume(10, true, 'average'));
    }, pct);
  add('MS-094', 'msUpDownVolume', 'Regra Eagle. Volume de alta dividido pelo de baixa nos 50 pregões anteriores, sem empates nem o dia atual.',
    c => {
      const bars = c.metrics.daily;
      if (bars.length < 52) return null;
      let gains = 0, losses = 0;
      for (let i = bars.length - 51; i < bars.length - 1; i++) {
        const b = bars[i], prior = bars[i - 1].close;
        if (b.close > prior) gains += b.volume;
        if (b.close < prior) losses += b.volume;
      }
      return ratio(gains, losses);
    }, { unit: '×' });
  add('MS-100', 'msAtr', 'Regra Eagle. Média simples das amplitudes verdadeiras dos 30 dias anteriores.',
    c => priorAtr(c.metrics.daily, 30, false));
  for (const [i, n] of [21, 30, 50].entries()) {
    add('MS-10' + (i + 1), 'msAtrPct' + n + 'd',
      'Regra Eagle. Média simples das amplitudes verdadeiras dos ' + n + ' dias anteriores em % do fechamento de ontem.',
      c => priorAtr(c.metrics.daily, n, true), pct);
  }
};

export const priceExtras: Register = add => {
  priceVolume(add);
  sessions(add);
  candles(add);
  signals(add);
  variants(add);
};
