import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartCountdown, formatCountdown } from './chartCountdown.ts';
import type { Bar } from './barAggregation.ts';

const ONE_DAY = 86400;
// 2026-12-07 é uma segunda-feira; os tempos das barras são o relógio de Nova York.
const MONDAY = Date.UTC(2026, 11, 7) / 1000;
const bar = (time: number): Bar => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 });
// chartCountdown recebe o relógio real e converte; aqui vamos no sentido inverso.
const realClock = (newYork: number) => newYork - (new Date(newYork * 1000).getUTCMonth() >= 10 ? -5 : -4) * 3600;

test('formata o tempo restante como no Lab', () => {
  assert.equal(formatCountdown(90), '1m 30s');
  assert.equal(formatCountdown(3 * 3600 + 4 * 60), '3h 4m');
  assert.equal(formatCountdown(2 * ONE_DAY + 5 * 3600), '2d 5h');
  assert.equal(formatCountdown(-10), '0m 0s');
});

test('no intradiário conta até o fim da própria barra', () => {
  const start = MONDAY + 10 * 3600;
  const now = realClock(start + 60);
  assert.equal(chartCountdown('5m', [bar(start)], now), '4m 0s');
});

test('no intradiário a barra não passa do fechamento do pregão', () => {
  const start = MONDAY + 15 * 3600 + 45 * 60;
  assert.equal(chartCountdown('30m', [bar(start)], realClock(start + 60)), '14m 0s');
});

test('o 8h Extended conta até as 20h no pregão de duração normal', () => {
  const start = MONDAY + 12 * 3600;
  assert.equal(chartCountdown('8h', [bar(start)], realClock(MONDAY + 17 * 3600), 'extended'), '3h 0m');
  assert.equal(chartCountdown('8h', [bar(start)], realClock(MONDAY + 20 * 3600), 'extended'), null);
});

test('no pregão reduzido o 4h Regular termina às 13h e o 8h Extended às 17h', () => {
  const fridayAfterThanksgiving = Date.UTC(2026, 10, 27) / 1000;
  const regular = bar(fridayAfterThanksgiving + 9.5 * 3600);
  const extended = bar(fridayAfterThanksgiving + 12 * 3600);
  const beforeClose = realClock(fridayAfterThanksgiving + 12.75 * 3600);
  assert.equal(chartCountdown('4h', [regular], beforeClose, 'regular'), '15m 0s');
  assert.equal(chartCountdown('4h', [regular], realClock(fridayAfterThanksgiving + 13 * 3600), 'regular'), null);
  assert.equal(chartCountdown('8h', [extended], realClock(fridayAfterThanksgiving + 16 * 3600), 'extended'), '1h 0m');
});

test('antes do início da barra não há contagem', () => {
  const start = MONDAY + 10 * 3600;
  assert.equal(chartCountdown('5m', [bar(start)], realClock(start - 60)), null);
});

test('no diário conta até as 16h, e só com a barra de hoje', () => {
  const now = realClock(MONDAY + 15 * 3600);
  assert.equal(chartCountdown('1D', [bar(MONDAY)], now), '1h 0m');
  assert.equal(chartCountdown('1D', [bar(MONDAY - ONE_DAY)], now), null);
});

test('fora do pregão e no fim de semana o diário não conta', () => {
  assert.equal(chartCountdown('1D', [bar(MONDAY)], realClock(MONDAY + 8 * 3600)), null);
  const saturday = MONDAY + 5 * ONE_DAY;
  assert.equal(chartCountdown('1D', [bar(saturday)], realClock(saturday + 12 * 3600)), null);
});

test('o semanal conta até a sexta e segue no pós-mercado', () => {
  assert.equal(chartCountdown('1W', [bar(MONDAY)], realClock(MONDAY + 15 * 3600)), '4d 1h');
  // segunda às 17h, já no pós-mercado: o semanal continua contando
  assert.equal(chartCountdown('1W', [bar(MONDAY)], realClock(MONDAY + 17 * 3600)), '3d 23h');
  // depois das 20h a regra do pregão volta a valer
  assert.equal(chartCountdown('1W', [bar(MONDAY)], realClock(MONDAY + 21 * 3600)), null);
});

test('sem barras não há contagem', () => {
  assert.equal(chartCountdown('1D', [], realClock(MONDAY + 12 * 3600)), null);
});

test('num par cripto conta no relógio UTC, também no fim de semana', () => {
  // Sábado 12/12/2026: as barras e o relógio são UTC (tempo do gráfico = segundos UTC).
  const saturday = Date.UTC(2026, 11, 12) / 1000;
  assert.equal(chartCountdown('4h', [bar(saturday + 20 * 3600)], saturday + 22 * 3600, 'continuous'), '2h 0m', 'até a meia-noite');
  assert.equal(chartCountdown('1D', [bar(saturday)], saturday + 23 * 3600 + 30 * 60, 'continuous'), '30m 0s');
  // A semana começa na segunda-feira 07/12 e fecha na segunda seguinte, à meia-noite UTC.
  assert.equal(chartCountdown('1W', [bar(saturday - 5 * ONE_DAY)], saturday + 12 * 3600, 'continuous'), '1d 12h');
  assert.equal(chartCountdown('1D', [bar(saturday - ONE_DAY)], saturday + 60, 'continuous'), null, 'a barra do dia ainda não chegou');
});
