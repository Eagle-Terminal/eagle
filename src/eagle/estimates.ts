import type { Context, Inputs, Register } from './extension.ts';

type Metric = 'eps' | 'sales';
type Period = 'Q' | 'Y';
type Amount = number | null;
type Group = 'fund' | 'insider';

export const estimateInputs: Inputs = {
  currentQuarterOffset: 'number', currentYearOffset: 'number',
  intradayDate: 'date', intradayEps: 'number', intradaySales: 'number',
  ownershipSharesQ: 'series', fundCountQ: 'series', fundSharesQ: 'series', insiderSharesQ: 'series',
  fundShares: 'number', insiderShares: 'number',
  shortShares: 'series', shortAvgVolume: 'series', shortSharesOutstanding: 'number', shortSharesFloat: 'number',
  weeklyCallMid: 'number', weeklyPutMid: 'number', monthlyCallMid: 'number', monthlyPutMid: 'number',
};
for (const metric of ['eps', 'sales']) {
  for (const period of ['Q', 'Y']) {
    for (const key of ['Estimate', 'Consensus', 'Guide', 'GuideLow', 'GuideHigh']) {
      estimateInputs[metric + key + period] = 'series';
    }
  }
}

function change(x: Amount, base: Amount) {
  return x == null || !base ? null : 100 * (x - base) / Math.abs(base);
}

function nonnegative(x: Amount) {
  return x != null && x >= 0 ? x : null;
}

function ratio(amount: Amount, base: Amount, factor = 1) {
  return amount == null || amount < 0 || base == null || base <= 0 ? null : factor * amount / base;
}

function price(ctx: Context) {
  const value = ctx.get('price');
  return typeof value === 'number' && value > 0 ? value : null;
}

// Para o guidance aceitamos um ponto explícito ou as duas pontas do mesmo intervalo.
function projection(ctx: Context, metric: Metric, period: Period, index: number, guided: boolean) {
  if (!guided) return ctx.num(metric + 'Estimate' + period, index);
  const value = ctx.num(metric + 'Guide' + period, index);
  if (value !== null) return value;
  const low = ctx.num(metric + 'GuideLow' + period, index);
  const high = ctx.num(metric + 'GuideHigh' + period, index);
  return low == null || high == null || low > high ? null : (low + high) / 2;
}

// Histórico em ordem decrescente. O homólogo de Q+1 é Q−3, o de Y+1 é Y0.
// Se o homólogo ainda não saiu, ambas as pontas vêm da mesma série futura.
function growth(ctx: Context, metric: Metric, period: Period, index: number, guided = false) {
  const prior = index - (period === 'Q' ? 4 : 1);
  const base = prior < 0 ? ctx.num(metric + period, -prior - 1) : projection(ctx, metric, period, prior, guided);
  return change(projection(ctx, metric, period, index, guided), base);
}

function averageGrowth(ctx: Context, metric: Metric, period: Period, n: number) {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const rate = growth(ctx, metric, period, i);
    if (rate == null) return null;
    total += rate;
  }
  return total / n;
}

function accelerating(ctx: Context, metric: Metric, n: number) {
  let previous = change(ctx.num(metric + 'Q', 0), ctx.num(metric + 'Q', 4));
  if (previous == null) return null;
  let rising = true;
  for (let i = 0; i < n; i++) {
    const next = growth(ctx, metric, 'Q', i);
    if (next == null) return null;
    if (next <= previous) rising = false;
    previous = next;
  }
  return Number(rising);
}

// O exercício corrente pode já ser posterior ao primeiro exercício ainda não publicado.
function fiscalIndex(ctx: Context, period: Period, next: boolean) {
  const offset = ctx.num(period === 'Q' ? 'currentQuarterOffset' : 'currentYearOffset');
  return offset != null && offset >= 0 && Number.isSafeInteger(offset) ? offset + Number(next) : null;
}

const forecasts: Register = add => {
  for (const [metric, name, first, growthQ, growthY, guideGrowth, surprise, average, accel, intraday] of [
    ['eps', 'EPS', 20049, 20109, 10705, 20116, 20121, 20134, 20113, 20042],
    ['sales', 'receita', 20158, 20218, 10715, 20228, 20233, 20222, 20225, 20154],
  ] as const) {
    const unit = metric === 'eps' ? 'moeda/ação' : 'moeda';
    const eventKey = metric === 'eps' ? 'intradayEps' : 'intradaySales';
    add(intraday, eventKey, 'Divulgação de ' + name + ' da sessão, via ' + eventKey + ' com intradayDate igual à data de corte e à da última barra.',
      ctx => ctx.asOf !== null && ctx.text('intradayDate') === ctx.asOf ? ctx.num(eventKey) : null, {mode: 'input', unit});

    for (const period of ['Q', 'Y'] as const) {
      const quarters = period === 'Q';
      const label = quarters ? 'trimestre' : 'exercício';
      const prefix = metric + 'Consensus' + period;
      for (let i = 0; i < (quarters ? 13 : 6); i++) {
        const key = prefix + '[' + i + ']';
        const observation = (i + 1) + 'º ' + label + ' mais recente divulgado';
        add(first + (quarters ? 3 : 18) + i, prefix + (i + 1),
          'Consenso de ' + name + ' congelado antes da divulgação do ' + observation + ', em ' + key + '.',
          ctx => ctx.num(prefix, i), {mode: 'input', unit});
        if (quarters && i >= 7) continue;
        add(surprise + (quarters ? 0 : 7) + i, metric + 'Surprise' + period + (i + 1),
          'Surpresa de ' + name + ' do ' + observation + '. Diferença entre ' + metric + period + '[' + i +
          '] e ' + key + ', em % do módulo do consenso anterior ao anúncio.',
          ctx => change(ctx.num(metric + period, i), ctx.num(prefix, i)), {unit: '%'});
      }

      for (let i = 0; i < (quarters ? 3 : 2); i++) {
        const offset = quarters ? i : i + 3;
        const suffix = period + (i + 1);
        const horizon = (i + 1) + 'º ' + label + ' ainda não divulgado';
        const estimate = metric + 'Estimate' + period;
        const guide = metric + 'Guide' + period;
        const comparison = !quarters && i === 1 ? 'a projeção anterior da mesma fonte' : 'o realizado de um ano antes';
        add(first + (quarters ? 0 : 16) + i, estimate + (i + 1),
          'Consenso de ' + name + ' do ' + horizon + ' em ' + estimate + '[' + i + '].',
          ctx => projection(ctx, metric, period, i, false), {mode: 'input', unit});
        add(first + 24 + offset, guide + (i + 1),
          'Projeção de ' + name + ' do emissor para o ' + horizon + '. Usa ' + guide + '[' + i +
          '] ou a média entre ' + metric + 'GuideLow' + period + ' e ' + metric + 'GuideHigh' + period + '.',
          ctx => projection(ctx, metric, period, i, true), {unit});
        add(quarters ? growthQ + i : i === 0 ? growthY : growthQ + 3, metric + 'EstimateGrowth' + suffix,
          'Variação anual do consenso de ' + name + ' para o ' + horizon + ' sobre ' + comparison + '.',
          ctx => growth(ctx, metric, period, i), {unit: '%'});
        add(guideGrowth + offset, metric + 'GuideGrowth' + suffix,
          'Variação anual da projeção de ' + name + ' do emissor para o ' + horizon + ' sobre ' + comparison + '.',
          ctx => growth(ctx, metric, period, i, true), {unit: '%'});
        if (quarters) {
          add(accel + i, metric + 'EstimateAccel' + suffix,
            '1 se o crescimento anual de ' + name + ' subir a cada trimestre do último realizado até o ' + horizon + '.',
            ctx => accelerating(ctx, metric, i + 1), {unit: '1/0'});
        }
        if (i > 0) {
          add(average + (quarters ? i - 1 : 2), metric + 'EstimateAvgGrowth' + suffix,
            'Média dos crescimentos anuais do consenso de ' + name + ' nos próximos ' + (i + 1) + ' ' + label + 's.',
            ctx => averageGrowth(ctx, metric, period, i + 1), {unit: '%'});
        }
      }
    }
  }

  for (const [code, id, period, next, label] of [
    ['MS-018', 'epsEstimateCurrentQuarterPct', 'Q', false, 'trimestre corrente'],
    ['MS-041', 'epsEstimateCurrentYearPct', 'Y', false, 'exercício corrente'],
    ['MS-042', 'epsEstimateNextYearPct', 'Y', true, 'exercício seguinte'],
  ] as const) {
    add(code, id, 'Crescimento anual do consenso de EPS do ' + label + ', alinhado por ' +
      (period === 'Q' ? 'currentQuarterOffset' : 'currentYearOffset') + '.',
      ctx => {
        const target = fiscalIndex(ctx, period, next);
        return target == null ? null : growth(ctx, 'eps', period, target);
      }, {unit: '%'});
  }
  add(20257, 'forwardPE', 'Preço dividido pelo consenso de EPS do próximo exercício completo, em epsEstimateY[currentYearOffset + 1]. Exige EPS positivo.',
    ctx => {
      const target = fiscalIndex(ctx, 'Y', true);
      return target == null ? null : ratio(price(ctx), ctx.num('epsEstimateY', target));
    }, {unit: '×', aliases: ['P/L projetado']});
};

function ownership(ctx: Context, group: Group, index?: number) {
  return index == null
    ? ratio(ctx.num(group + 'Shares'), ctx.num('sharesOutstanding'), 100)
    : ratio(ctx.num(group + 'SharesQ', index), ctx.num('ownershipSharesQ', index), 100);
}

function fundCount(ctx: Context, index: number) {
  const count = nonnegative(ctx.num('fundCountQ', index));
  return Number.isSafeInteger(count) ? count : null;
}

const holdings: Register = add => {
  for (const [group, label, first, current] of [
    ['fund', 'fundos', 20629, 10800], ['insider', 'insiders', 20653, 10801],
  ] as const) {
    add(current, group + 'Ownership', 'Participação atual de ' + label + ' em %. Usa ' + group + 'Shares dividido por sharesOutstanding.',
      ctx => ownership(ctx, group), {unit: '%'});
    for (let i = 0; i < 8; i++) {
      const n = i + 1;
      const observation = n + 'º trimestre mais recente';
      add(first + i, group + 'OwnershipQ' + n, 'Participação de ' + label + ' no ' + observation + '. Divide ' +
        group + 'SharesQ[' + i + '] por ownershipSharesQ[' + i + '] na mesma data.',
        ctx => ownership(ctx, group, i), {unit: '%'});
      add(first + 8 + i, group + 'OwnershipUpQ' + n, 'Regra Eagle. 1 se a participação de ' + label +
        ' no último trimestre superar a de ' + n + (n === 1 ? ' trimestre antes.' : ' trimestres antes.'),
        ctx => {
          const current = ownership(ctx, group, 0), prior = ownership(ctx, group, n);
          return current == null || prior == null ? null : Number(current > prior);
        }, {unit: '1/0'});
      add(first + 16 + i, group + 'OwnershipGrowthQ' + n, 'Variação relativa da participação de ' + label +
        ' no ' + observation + ' contra o trimestre imediatamente anterior.',
        ctx => change(ownership(ctx, group, i), ownership(ctx, group, n)), {unit: '%'});
    }
  }
  for (let i = 0; i < 8; i++) {
    add(20735 + i, 'fundCountQ' + (i + 1), 'Fundos distintos com posição positiva no ' + (i + 1) +
      'º trimestre mais recente, em fundCountQ[' + i + '].', ctx => fundCount(ctx, i), {mode: 'input', unit: 'fundos'});
  }
  add('MS-065', 'fundCountChangePct', 'Regra Eagle. Variação percentual do número de fundos entre os dois últimos trimestres de fundCountQ.',
    ctx => change(fundCount(ctx, 0), fundCount(ctx, 1)), {unit: '%'});
};

function short(ctx: Context, index = 0) {
  return nonnegative(ctx.num('shortShares', index));
}

const shortInterest: Register = add => {
  add(20622, 'priorShortInterest', 'Saldo vendido a descoberto no relatório anterior, em shortShares[1].',
    ctx => short(ctx, 1), {mode: 'input', unit: 'ações'});
  add(20623, 'shortInterest', 'Saldo vendido a descoberto no último relatório, em shortShares[0].',
    ctx => short(ctx), {mode: 'input', unit: 'ações'});
  add(20624, 'shortOutstandingPct', 'Saldo vendido em % das ações da mesma classe. Usa shortSharesOutstanding ou sharesOutstanding se já alinhado ao relatório.',
    ctx => ratio(short(ctx), ctx.num('shortSharesOutstanding') ?? ctx.num('sharesOutstanding'), 100), {unit: '%'});
  add(20625, 'shortFloatPct', 'Saldo vendido em % do float. Usa shortSharesFloat ou sharesFloat se já alinhado ao relatório.',
    ctx => ratio(short(ctx), ctx.num('shortSharesFloat') ?? ctx.num('sharesFloat'), 100), {unit: '%'});
  add(20626, 'shortChangePct', 'Variação percentual do saldo vendido entre os dois últimos relatórios de shortShares.',
    ctx => change(short(ctx), short(ctx, 1)), {unit: '%'});
  for (const [index, n] of [20, 50].entries()) {
    add(20627 + index, 'daysToCover' + n + 'd', 'Último saldo de shortShares dividido pelo volume médio dos últimos ' +
      n + ' pregões. Exige barras diárias fechadas, incluindo a última.',
      ctx => {
        const bars = ctx.metrics.daily;
        if (bars.length < n) return null;
        let total = 0;
        for (let i = bars.length - n; i < bars.length; i++) {
          if (bars[i].volume < 0) return null;
          total += bars[i].volume;
        }
        return ratio(short(ctx), total / n);
      }, {unit: 'dias'});
  }
  for (let i = 0; i < 3; i++) {
    add('MS-' + (153 + i), 'shortDaysReport' + (i + 1),
      'Saldo do ' + (i + 1) + 'º relatório mais recente dividido pela média diária do mesmo relatório. Usa shortShares[' +
      i + '] e shortAvgVolume[' + i + '].',
      ctx => ratio(short(ctx, i), ctx.num('shortAvgVolume', i)), {unit: 'dias'});
  }
};

const options: Register = add => {
  for (const [id, term, label] of [[20483, 'weekly', 'semanal'], [20485, 'monthly', 'mensal']] as const) {
    const description = 'Regra Eagle. Soma dos preços médios da última sessão da call e da put ATM com mesmo strike e vencimento ' +
      label + ' em ' + term + 'CallMid e ' + term + 'PutMid.';
    const move = (ctx: Context) => {
      const call = nonnegative(ctx.num(term + 'CallMid')), put = nonnegative(ctx.num(term + 'PutMid'));
      return call == null || put == null ? null : call + put;
    };
    add(id, term + 'ImpliedMovePct', description + ' Em % do preço do ativo.', ctx => ratio(move(ctx), price(ctx), 100), {unit: '%'});
    add(id + 1, term + 'ImpliedMove', description + ' Em moeda por ação.', move, {unit: 'moeda/ação'});
  }
};

export const estimates: Register = add => {
  forecasts(add);
  holdings(add);
  shortInterest(add);
  options(add);
};
