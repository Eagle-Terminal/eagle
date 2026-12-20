import type { MarketField } from './fields.ts';
import type { MarketMetrics } from './marketMetrics.ts';

type Calculate = (metrics: MarketMetrics) => number | string | null;
type Metric = MarketField & { read: Calculate };
export const extraMetrics: Metric[] = [];

// Uma única inscrição define documentação, unidade, equivalência e cálculo.
// Os IDs numéricos pertencem ao Lab. Uma proposta própria do Eagle não recebe ID externo.
function family(category: string) {
  return (id: string, canonical: number | string | null, name: string, description: string,
    read: Calculate, unit?: string, type: 'number' | 'string' = 'number') => {
    const canonicalId = typeof canonical === 'number' ? 'LAB-' + canonical : canonical ?? undefined;
    extraMetrics.push({ id, name, category, canonicalId, type, description, unit, read });
  };
}
const price = family('Preço');
const returns = family('Variações');
const volume = family('Volume');
const trend = family('Médias móveis');
const volatility = family('Volatilidade');
const indicators = family('Indicadores');
const flag = '1/0';

for (const [prefix, interval, label, open, high, low, vol, cr] of [
  ['weekly', 'W', 'semanal', 20000, 20002, 20003, 20004, 7],
  ['monthly', 'M', 'mensal', 20005, 20006, 20007, 20008, 10200],
] as const) {
  const support = 'Usa a barra ' + label + ' ou agrega dias em UTC, incluindo o período em formação.';
  for (const [suffix, key, title, id] of [
    ['Open', 'open', 'Abertura', open], ['High', 'high', 'Máxima', high], ['Low', 'low', 'Mínima', low],
    ['Volume', 'volume', 'Volume', vol],
  ] as const) {
    const add = key === 'volume' ? volume : price;
    add(prefix + suffix, id, title + ' ' + label, support, m => m.series(interval).at(-1)?.[key] ?? null);
  }
  price(interval === 'W' ? 'wcr' : 'mcr', cr, 'Posição do fechamento ' + label,
    'Posição entre mínima e máxima em percentual. ' + support, m => m.closingRange(interval), '%');
}
price('dcr', 8, 'Posição do fechamento diário', 'Posição entre mínima e máxima do dia. Faixa zero retorna null.',
  m => m.closingRange('D'), '%');
price('previousWeekHigh', 'MS-166', 'Máxima da semana anterior', 'Máxima da semana anterior à atual, em barras semanais ou diárias.',
  m => m.series('W').at(-2)?.high ?? null);

for (const [key, suffix, title, absolute, pct] of [
  ['open', 'Open', 'abertura', 10101, 227], ['high', 'High', 'máxima', 20405, 20409], ['low', 'Low', 'mínima', 20406, 20410],
] as const) {
  returns('changeFrom' + suffix, absolute, 'Variação desde a ' + title, 'Fechamento menos a ' + title + ' da barra diária.',
    m => m.dailyChange(key, false));
  returns('changePctFrom' + suffix, pct, 'Variação percentual desde a ' + title,
    'Variação do fechamento em relação à ' + title + ' da barra diária.', m => m.dailyChange(key, true), '%');
}

for (const [i, n] of [1, 3, 5, 7, 10, 15, 20, 25, 30, 34, 40, 50, 60, 63, 65, 70, 80, 90, 100, 126, 150, 189, 200, 252].entries()) {
  const horizon = n === 1 ? '1 pregão' : n + ' pregões';
  const description = 'Compara o fechamento diário atual ao de ' + horizon + ' atrás.';
  if (i <= 7) returns('change' + n + 'd', i === 0 ? 10100 : 20441 + i, 'Variação em ' + horizon,
    description, m => m.dailyChange(n, false));
  returns('changePct' + n + 'd', i === 0 ? 218 : 10119 + i, 'Retorno em ' + horizon,
    description, m => m.dailyChange(n, true), '%');
}
for (const [i, canonical] of [10102, 20454, 20455, 20456].entries()) {
  returns('changePct' + (i + 1) + 'dAgo', canonical, 'Retorno de ' + (i === 0 ? 'ontem' : (i + 1) + ' pregões atrás'),
    'Retorno de uma única sessão diária em relação à sessão imediatamente anterior.', m => m.dailyChange(1, true, i + 1), '%');
}
for (const [n, suffix, canonical] of [
  [1, '1m', 10106], [3, '3m', 10107], [6, '6m', 10108], [12, '1y', 10109], [18, '18m', 20449],
  [24, '2y', 20450], [36, '3y', 20451], [48, '4y', 20452], [60, '5y', 20453],
] as const) {
  const horizon = n === 1 ? '1 mês' : n % 12 ? n + ' meses' : n === 12 ? '1 ano' : n / 12 + ' anos';
  returns('changePct' + suffix, canonical, 'Retorno em ' + horizon, 'Compara o fechamento ao último disponível até a data de ' +
    horizon + ' atrás no calendário UTC. Exige barras diárias datadas.', m => m.calendarChange(n), '%');
}
for (const [interval, title, id] of [
  ['W', 'na semana', 10103], ['M', 'no mês', 10104], ['Q', 'no trimestre', 10105], ['Y', 'no ano', 280],
] as const) {
  returns('changePct' + interval + 'td', id, 'Retorno ' + title,
    'Compara o fechamento ao último do período anterior em UTC. Usa dias ou o intervalo indicado. A semana começa na segunda-feira.',
    m => m.calendarChange(interval), '%');
}
returns('changeWtd', 20439, 'Variação na semana', 'Diferença para o último fechamento da semana anterior, em barras diárias ou semanais.',
  m => m.calendarChange('W', false));
returns('changeFromWeekOpen', 20440, 'Variação desde a abertura semanal', 'Fechamento menos a primeira abertura da semana.',
  m => m.fromWeekOpen(false));
returns('changePctFromWeekOpen', 20441, 'Retorno desde a abertura semanal', 'Variação percentual desde a primeira abertura da semana.',
  m => m.fromWeekOpen(true), '%');
for (const [id, label, unfilled, canonical] of [['gap', 'Gap de abertura', false, 20425], ['unfilledGap', 'Gap em aberto', true, 20426]] as const) {
  const description = 'Compara a abertura diária ao fechamento anterior.' + (unfilled ? ' Retorna null quando a faixa do dia já tocou esse fechamento.' : '');
  returns(id, canonical, label, description, m => m.gap(false, unfilled));
  returns(id + 'Pct', canonical + 2, label + ' em percentual', description, m => m.gap(true, unfilled), '%');
}
for (const [field, suffix, label, distance, event] of [
  ['high', 'High', 'máxima', 10203, 20431], ['low', 'Low', 'mínima', 10204, 20432],
] as const) {
  price('pctOff' + suffix + '52w', distance, 'Distância da ' + label + ' de 52 semanas',
    'Variação do último fechamento diário em relação à ' + label + ' dos últimos 365 dias corridos.',
    m => m.extreme(field, 'distance'), '%');
  price('at' + suffix + '52wThisWeek', event, 'Toque na ' + label + ' de 52 semanas nesta semana',
    '1 quando a semana atual tocou a ' + label + ' dos últimos 365 dias. Requer barras diárias.',
    m => m.extreme(field, 'week'), flag);
}
price('atHigh52wToday', 20429, 'Máxima de 52 semanas hoje', '1 se a máxima diária iguala a maior dos últimos 365 dias.',
  m => m.extreme('high', 'today'), flag);

const anchors = [
  ['D', 'Daily', 'diário'], ['W', 'Wtd', 'da semana'], ['M', 'Mtd', 'do mês'], ['Y', 'Ytd', 'do ano'],
] as const;
for (const [i, [key, suffix, title]] of anchors.entries()) {
  const info = 'VWAP ' + title + ' aproximado por (máxima + mínima + fechamento) / 3 ponderado pelo volume das barras diárias ou intradiárias em UTC.';
  price('vwap' + suffix, 20421 + i, 'VWAP ' + title, info, m => m.vwap(key, 'price'));
  price('pctFromVwap' + suffix, 20413 + i, 'Distância do VWAP ' + title, 'Distância percentual do ' + info,
    m => m.vwap(key, 'distance'), '%');
  price('aboveVwap' + suffix, 20417 + i, 'Preço acima do VWAP ' + title, '1 se o fechamento supera o ' + info,
    m => m.vwap(key, 'above'), flag);
}

for (const [i, n] of [5, 8, 10, 21, 50, 150, 200].entries()) {
  for (const [method, suffix, canonical] of [['sma', 'Sma', 10220], ['ema', 'Ema', 10240]] as const) {
    trend('priceVs' + suffix + n + 'd', canonical + i, 'Preço vs. ' + method.toUpperCase() + ' de ' + n + ' dias',
      'Variação do preço em relação à média ' + (method === 'sma' ? 'simples' : 'exponencial') + ' de ' + n + ' fechamentos diários, incluindo o atual.',
      m => m.priceVs(method, n, false), '%');
  }
}
for (const [i, n] of [10, 30, 40].entries()) {
  trend('priceVsSma' + n + 'w', 20457 + i, 'Preço vs. SMA de ' + n + ' semanas',
    'Variação do preço em relação à média de ' + n + ' fechamentos semanais, incluindo a semana atual disponível.',
    m => m.priceVs('sma', n, true), '%');
}
for (const [i, periods] of [[10, 21, 50], [50, 150], [50, 200], [50, 150, 200], [150, 200]].entries()) {
  const order = periods.join(' > ');
  trend('sma' + periods.join('Above'), 20555 + i, 'Ordem das médias ' + order,
    '1 se as médias simples diárias obedecem à ordem estrita ' + order + '.', m => m.ordered(periods), flag);
}
for (let i = 1; i <= 5; i++) {
  trend('sma200Above' + i + 'mAgo', 20559 + i, 'SMA 200 acima do valor de ' + i * 21 + ' pregões atrás',
    '1 se a SMA de 200 dias supera seu valor de ' + i * 21 + ' pregões atrás. Cada mês representa 21 pregões.',
    m => m.aboveHistorical(0, i), flag);
  if (i > 1) trend('sma200At' + (i - 1) + 'mAbove' + i + 'mAgo', 20563 + i,
    'SMA 200 de ' + (i - 1) * 21 + ' pregões atrás acima da de ' + i * 21,
    '1 se a média mais recente supera a anterior, com meses de 21 pregões.', m => m.aboveHistorical(i - 1, i), flag);
}
for (const n of [3, 5, 20, 50, 200]) {
  trend('sma' + n + 'SlopePctEagle', null, 'Inclinação percentual da SMA ' + n + ' (Eagle)',
    'Variação percentual da média simples diária em relação ao pregão anterior.', m => m.slope(n, false), '%');
  trend('sma' + n + 'SlopeAdrEagle', null, 'Inclinação da SMA ' + n + ' em ADR (Eagle)',
    'Diferença entre as médias de hoje e ontem dividida pela amplitude diária média de 20 pregões.', m => m.slope(n, true), '×');
}
indicators('stageAnalysis30', 10600, 'Estágio de Weinstein de 30 semanas',
  'Aproximação do Lab pela inclinação de quatro semanas da SMA 30. S1 a S4, com A se houve mudança nas últimas seis semanas. Usa semanas encerradas.',
  m => m.stage30(), undefined, 'string');

for (const [i, n] of [5, 10, 15, 20, 50].entries()) {
  volume('avgVolume' + n + 'd', 10320 + i, 'Volume médio de ' + n + ' dias',
    'Média dos volumes dos ' + n + ' pregões anteriores, excluindo o atual.', m => m.volume(n, false, 'average'));
}
for (const [i, n] of [5, 10, 20, 50].entries()) {
  const base = 'volume diário dividido pela média dos ' + n + ' pregões anteriores.';
  volume('relativeVolume' + n + 'd', n === 20 ? 11 : 10360 + i, 'Volume relativo de ' + n + ' dias',
    'Múltiplo do ' + base, m => m.volume(n, false, 'relative'), '×');
  volume('runRate' + n + 'd', 20460 + i, 'Ritmo do volume de ' + n + ' dias',
    'No fechamento, 100 vezes o ' + base, m => m.volume(n, false, 'runRate'), '%');
}
for (const [i, n] of [10, 30, 40].entries()) {
  volume('avgVolume' + n + 'w', 20468 + i, 'Volume médio de ' + n + ' semanas',
    'Média dos volumes das ' + n + ' semanas anteriores à atual. Exige volumes semanais ou diários.',
    m => m.volume(n, true, 'average'));
}
for (const weekly of [false, true]) {
  for (const [i, n] of (weekly ? [1, 10, 30, 40] : [1, 10, 20, 50]).entries()) {
    const label = n === 1 ? weekly ? 'semana anterior' : 'sessão anterior' : 'média de ' + n + (weekly ? ' semanas' : ' dias');
    volume('volumeVs' + n + (weekly ? 'w' : 'd'), (weekly ? 20475 : 20471) + i, 'Volume vs. ' + label,
      'Variação percentual do volume ' + (weekly ? 'semanal' : 'diário') + ' contra a ' + label + ', excluindo o período atual da referência.',
      m => m.volume(n, weekly, 'vs'), '%');
  }
}
for (const [i, n] of [5, 10, 20].entries()) {
  volume('volumeAbove' + n + 'd', 'MS-09' + (7 + i), 'Volume supera ' + n + ' dias',
    '1 se o volume de hoje supera o de cada um dos ' + n + ' pregões anteriores.', m => m.volumeRecord(n), flag);
}
volume('highestVolume1y', 20465, 'Maior volume em um ano', '1 se o volume diário atinge o maior valor dos últimos 365 dias.',
  m => m.extreme('volume', 'today'), flag);
volume('dollarVolume', 10300, 'Volume financeiro diário', 'Aproximação pelo fechamento diário multiplicado pelo volume do dia.', m => {
  const b = m.daily.at(-1);
  return b ? b.close * b.volume : null;
});
for (const [i, n] of [20, 50].entries()) {
  volume('avgDollarVolume' + n + 'd', 10340 + i, 'Volume financeiro médio de ' + n + ' dias',
    'Média de fechamento × volume nos ' + n + ' pregões anteriores, excluindo o atual.', m => m.volume(n, false, 'amount'));
  volume('upDownVolume' + n + 'd', i ? 14 : 10301, 'Volume de alta sobre baixa de ' + n + ' dias',
    'Volume dos pregões de alta dividido pelo dos de baixa. Exclui empates e inclui o pregão atual.', m => m.upDown(n), '×');
}

for (const [i, n] of [1, 2, 5, 10, 14, 20].entries()) {
  const horizon = n === 1 ? '1 dia' : n + ' dias';
  volatility('adr' + n + 'd', 10400 + i, 'Amplitude média de ' + horizon,
    'Média da diferença entre máxima e mínima em ' + horizon + ', incluindo o dia atual.', m => m.adr(n, false));
  volatility('adrPct' + n + 'd', 10420 + i, 'Amplitude percentual média de ' + horizon,
    'Média de 100 × (máxima / mínima − 1) em ' + horizon + ', incluindo o dia atual.', m => m.adr(n, true), '%');
  if (n > 1) {
    volatility('atr' + n + 'd', 10439 + i, 'ATR de ' + horizon,
      'Amplitude verdadeira diária de ' + horizon + ' com suavização de Wilder.', m => m.atr(n, false));
    volatility('atrPct' + n + 'd', 10459 + i, 'ATR percentual de ' + horizon,
      '100 vezes o ATR diário de Wilder de ' + horizon + ' dividido pelo fechamento.', m => m.atr(n, true), '%');
  }
}
volatility('atrMultSma50d', 10302, 'Distância da SMA 50 em ATR',
  'Fechamento menos a média de 50 dias, dividido pelo ATR de 14 dias.', m => m.distance('atr', 'sma50'), '×');
for (const [direction, suffix, label] of [[1, 'Upper', 'superior'], [-1, 'Lower', 'inferior']] as const) {
  volatility('pctFrom' + suffix + 'BbEagle', null, 'Distância da banda ' + label + ' (Eagle)',
    'Variação do preço contra a banda ' + label + ' de Bollinger de 20 dias com dois desvios-padrão populacionais.',
    m => m.bollinger(direction), '%');
}
for (const method of ['atr', 'adr'] as const) {
  const title = method === 'atr' ? 'ATR de 14 dias' : 'ADR de 20 dias';
  const suffix = method === 'atr' ? 'Atr' : 'Adr';
  volatility(method + 'PctFromLowEagle', null, 'Distância da mínima em ' + title + ' (Eagle)',
    'Fechamento menos a mínima da sessão, como percentual do ' + title + '.', m => m.distance(method, 'low'), '%');
  volatility('previousRangePct' + suffix + 'Eagle', null, 'Amplitude anterior em ' + title + ' (Eagle)',
    'Amplitude do pregão anterior como percentual do ' + title + ' até aquele pregão.', m => m.previousRange(method, true), '%');
  volatility('previousRangeBelow' + suffix, method === 'atr' ? 20616 : 20617, 'Amplitude anterior abaixo do ' + title,
    '1 se a amplitude do pregão anterior foi menor que o ' + title + ' até aquele pregão.', m => m.previousRange(method, false), flag);
}
volatility('atrPctFromOpenEagle', null, 'Distância da abertura em ATR (Eagle)',
  'Fechamento menos a abertura do dia, como percentual do ATR de 14 dias.', m => m.distance('atr', 'open'), '%');
for (const [i, n] of [5, 10, 15, 20].entries()) {
  volatility('rmv' + n + 'd', [10530, 10531, 1995, 10532][i], 'Volatilidade relativa de ' + n + ' dias',
    'Aproximação do Lab. Escala a amplitude de três dias dividida pelo fechamento entre 0 e 100 pelos extremos de ' + n + ' pregões.',
    m => m.rmv(n));
}

const pattern = family('Padrões de preço');
const comparisons = [
  ['close', true, 'high'], ['close', true, 'low'], ['close', true, 'close'],
  ['close', false, 'high'], ['close', false, 'low'], ['high', true, 'high'], ['high', true, 'low'],
  ['high', false, 'high'], ['low', true, 'low'], ['low', false, 'high'], ['low', false, 'low'],
] as const;
const labels = { close: 'Fechamento', high: 'Máxima', low: 'Mínima' };
for (const [i, [left, above, right]] of comparisons.entries()) {
  const suffix = right[0].toUpperCase() + right.slice(1);
  const label = labels[left] + (above ? ' > ' : ' < ') + labels[right].toLowerCase() + ' anterior';
  pattern(left + (above ? 'Above' : 'Below') + 'Previous' + suffix, 20488 + i, label,
    '1 quando a comparação diária é verdadeira. ' + label + '.', m => m.compareYesterday(left, above, right), flag);
}
for (const [key, suffix, id] of [['high', 'High', 20499], ['low', 'Low', 20500]] as const) {
  pattern('openAt' + suffix, id, 'Abertura na ' + labels[key].toLowerCase(),
    '1 se a distância entre abertura e ' + labels[key].toLowerCase() + ' diárias é de até 0,000001.',
    m => m.openingAt(key), flag);
}
for (const [kind, daily, weekly, label, rule] of [
  ['inside', 20501, 20503, 'Barra interna', 'a máxima é menor e a mínima maior que as da barra anterior'],
  ['doubleInside', 20502, 20504, 'Barra interna dupla', 'as duas últimas barras ficam estritamente dentro das respectivas anteriores'],
  ['outside', 20505, 20506, 'Barra externa', 'a máxima é maior e a mínima menor que as da barra anterior'],
  ['outsideBullish', 20507, 20509, 'Barra externa de alta', 'a mínima rompe a mínima anterior e o fechamento supera a máxima anterior'],
  ['outsideBearish', 20508, 20510, 'Barra externa de baixa', 'a máxima supera a máxima anterior e o fechamento fica abaixo da mínima anterior'],
] as const) {
  pattern(kind + 'Day', daily, label + ' diária', '1 se ' + rule + ' em barras diárias.', m => m.pattern(false, kind), flag);
  pattern(kind + 'Week', weekly, label + ' semanal', '1 se ' + rule + ' em barras semanais ou dias agregados.', m => m.pattern(true, kind), flag);
}
pattern('threeWeeksTight', 20524, 'Três semanas com fechamentos próximos',
  'Aproximação do Lab. 1 se a diferença entre os três últimos fechamentos semanais encerrados não excede 1% do menor.',
  m => m.weeklySignal(true), flag);
pattern('fiveWeeksUpEagle', null, 'Cinco semanas de alta (Eagle)',
  '1 se os seis últimos fechamentos semanais encerrados são estritamente crescentes.', m => m.weeklySignal(false), flag);

const relative = family('Comparações com SPY');
relative('beta', 20487, 'Beta diário contra SPY',
  'Covariância dos retornos diários do ativo e de SPY dividida pela variância de SPY. Usa de 126 a 252 retornos consecutivos em datas comuns.',
  m => m.beta());
for (const [i, n] of [21, 63, 126, 252].entries()) {
  const months = n / 21, label = months === 1 ? '1 mês' : months + ' meses';
  const support = ' Compara fechamento / fechamento de SPY em ' + n + ' pregões alinhados.';
  relative('rsHigh' + months + 'm', 20597 + i, 'Nova máxima de força relativa em ' + label,
    '1 se a linha supera todos os valores anteriores na janela.' + support, m => m.rsExtreme(n, 'high'), flag);
  relative('rsLow' + months + 'm', 20618 + i, 'Nova mínima de força relativa em ' + label,
    '1 se a linha fica abaixo de todos os valores anteriores na janela.' + support, m => m.rsExtreme(n, 'low'), flag);
  relative('rsHighBeforePrice' + months + 'm', 20601 + i, 'Máxima de força relativa antes do preço em ' + label,
    '1 se a linha faz nova máxima e o preço não supera o maior fechamento anterior.' + support, m => m.rsExtreme(n, 'before'), flag);
}
for (const [i, n] of [3, 5, 10].entries()) {
  relative('rsWithin' + n + 'PctHigh', 20605 + i, 'Força relativa a até ' + n + '% da máxima',
    '1 se a razão dos fechamentos do ativo e de SPY está a até ' + n + '% de sua máxima dos últimos 252 pregões alinhados.',
    m => m.nearRsHigh(n), flag);
}
