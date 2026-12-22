import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barsNeeded, fetchDailyBars, runBacktest, windowStart } from './backtestHistory.ts';
import { emptyStrategy } from './strategies.ts';

const hoje = new Date('2026-12-22T12:00:00.000Z');
const base = emptyStrategy('s', 'Teste', 'AAPL', '2026-01-01T00:00:00.000Z');
const strategy = { ...base, entry: [{ left: 'close', op: '>' as const, right: '10' }],
  exit: [{ left: 'close', op: '<' as const, right: '10' }] };

/* O serviço devolve barras com "time" em segundos. Cada papel pode responder uma coisa
   diferente, que é como se testa o que acontece quando um deles falha. */
function servir(respostas: Record<string, { status?: number; bars?: { time: number; preco: number }[] }>) {
  const pedidos: string[] = [];
  globalThis.fetch = (async (url: string) => {
    const params = new URL(url, 'http://local').searchParams;
    const symbol = params.get('symbol')!;
    pedidos.push(symbol + '|' + params.get('bars'));
    const resposta = respostas[symbol];
    if (!resposta || resposta.status) return new Response('', { status: resposta?.status ?? 503 });
    return new Response(JSON.stringify({ bars: resposta.bars!.map(({ time, preco }) => ({
      time, open: preco, high: preco, low: preco, close: preco, volume: 1000 })) }), { status: 200 });
  }) as typeof fetch;
  return pedidos;
}

const dias = (precos: number[], desde = Date.UTC(2026, 0, 1) / 1000) =>
  precos.map((preco, i) => ({ time: desde + i * 86400, preco }));

test('a janela é contada no calendário, e as barras pedidas trazem o aquecimento junto', () => {
  assert.equal(windowStart({ unit: 'years', amount: 1 }, hoje), '2025-12-22');
  assert.equal(windowStart({ unit: 'years', amount: 10 }, hoje), '2016-12-22');
  assert.equal(windowStart({ unit: 'months', amount: 6 }, hoje), '2026-06-22');
  assert.equal(windowStart({ unit: 'months', amount: 18 }, hoje), '2025-06-22');

  // Um ano de pregões mais as 200 barras que a média mais longa precisa.
  assert.equal(barsNeeded({ unit: 'years', amount: 1 }), 452);
  assert.equal(barsNeeded({ unit: 'months', amount: 6 }), 326);
  // O serviço entrega uma página por vez, então o pedido não passa dela.
  assert.equal(barsNeeded({ unit: 'years', amount: 50 }), 10_000);
});

test('o serviço fora do ar vira recado, e não um resultado vazio que parece verdade', async () => {
  servir({ AAPL: { status: 503 } });
  assert.equal(await fetchDailyBars('AAPL', strategy.window), 'AAPL: the history service is unavailable right now.');
  servir({ AAPL: { status: 404 } });
  assert.equal(await fetchDailyBars('AAPL', strategy.window), 'AAPL: no history for this ticker.');
  servir({ AAPL: { bars: [] } });
  assert.equal(await fetchDailyBars('AAPL', strategy.window), 'AAPL: no history for this ticker.');

  servir({ AAPL: { bars: dias([11, 12]) } });
  const barras = await fetchDailyBars('AAPL', strategy.window);
  assert.ok(Array.isArray(barras));
  assert.deepEqual(barras[0], { date: '2026-01-01', open: 11, high: 11, low: 11, close: 11, volume: 1000 });
});

test('um papel sem histórico não apaga o resultado dos outros da watchlist', async () => {
  servir({
    AAPL: { bars: dias([11, 12, 9, 8]) },
    QUEBRA: { status: 503 },
    MSFT: { bars: dias([11, 12, 9, 8]) },
  });
  const run = await runBacktest({ ...strategy, window: { unit: 'years', amount: 1 } }, ['AAPL', 'QUEBRA', 'MSFT'], undefined, hoje);
  assert.ok(typeof run !== 'string', String(run));
  assert.deepEqual(run.symbols, ['AAPL', 'MSFT']);
  assert.deepEqual(run.failures, ['QUEBRA: the history service is unavailable right now.']);
  assert.equal(run.from, '2025-12-22');
  // Cada papel rendeu o seu trade, e eles vêm juntos em ordem de saída.
  assert.deepEqual(run.trades.map(trade => trade.symbol), ['AAPL', 'MSFT']);
  assert.equal(run.stats.trades, 2);

  // Todos falhando, o recado é o do primeiro, e não um resultado zerado.
  servir({ A: { status: 503 }, B: { status: 404 } });
  assert.equal(await runBacktest(strategy, ['A', 'B'], undefined, hoje), 'A: the history service is unavailable right now.');
  assert.equal(await runBacktest(strategy, [], undefined, hoje), 'This strategy has nothing to run on.');
  assert.equal(await runBacktest({ ...strategy, mode: 'manual', entry: [], exit: [] }, ['A'], undefined, hoje),
    'A manual strategy is measured by its Journal trades, not by a backtest.');
});
