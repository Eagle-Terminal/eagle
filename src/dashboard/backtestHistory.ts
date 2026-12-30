import { accessSession, eagleFetch } from '../eagleFetch.ts';
import { deliveryGroup } from '../monitor/delivery.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { MAX_PERIOD } from '../builder/script.ts';
import type { Bar } from '../builder/series.ts';
import { runStrategyOn } from './backtest.ts';
import { strategyStats } from './strategyStats.ts';
import { sessionEnded } from './usePanelFeed.ts';
import type { BacktestTrade, StrategyStats } from './strategyStats.ts';
import type { Strategy, StrategyWindow } from './strategies.ts';

/* Quem pede a história é esta camada, e não o motor: o motor recebe barras e devolve
   trades, o que o deixa testável sem rede nenhuma. */

const TRADING_DAYS: Record<StrategyWindow['unit'], number> = { years: 252, months: 21 };
/** O serviço entrega até dez mil barras por página, e isso já cobre quase quarenta anos. */
const PAGE_LIMIT = 10_000;
const TIMEOUT_MS = 30_000;
const NO_ACCESS = 'Check your session and run the backtest again.';
const CANCELLED = 'Backtest cancelled.';

/** O primeiro dia da janela, contado no calendário e não em barras. */
export function windowStart({ unit, amount }: StrategyWindow, today = new Date()): string {
  const date = new Date(today.getTime());
  if (unit === 'years') date.setUTCFullYear(date.getUTCFullYear() - amount);
  else date.setUTCMonth(date.getUTCMonth() - amount);
  return date.toISOString().slice(0, 10);
}

/* A janela mais o aquecimento: sem as barras anteriores, uma média de 200 períodos só
   teria valor depois de 200 dias de janela, e a estratégia pareceria não operar no começo. */
export const barsNeeded = (window: StrategyWindow) =>
  Math.min(PAGE_LIMIT, window.amount * TRADING_DAYS[window.unit] + MAX_PERIOD);

const barDate = (time: number) =>
  new Date(Math.abs(time) > 1e11 ? time : time * 1000).toISOString().slice(0, 10);

type ServiceBar = { time: number; open: number; high: number; low: number; close: number; volume: number };

/** As barras diárias de um papel, no formato que o motor e o Builder usam. */
export async function fetchDailyBars(symbol: string, window: StrategyWindow,
  signal?: AbortSignal): Promise<Bar[] | string> {
  const session = accessSession();
  if (signal?.aborted) return CANCELLED;
  if (session === null) return NO_ACCESS;
  const params = new URLSearchParams({ symbol: historySymbolFor(symbol) ?? symbol, interval: '1D',
    before: String(Math.floor(Date.now() / 1000)), bars: String(barsNeeded(window)) });
  let response: Response;
  try {
    response = await eagleFetch('/api/chart-history?' + params, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (signal?.aborted) return CANCELLED;
    if (sessionEnded(error) || session !== accessSession()) return NO_ACCESS;
    return symbol + ': the history service did not answer.';
  }
  if (response.status === 401 || response.status === 403) return NO_ACCESS;
  if (response.status === 404) return symbol + ': no history for this ticker.';
  if (!response.ok) return symbol + ': the history service is unavailable right now.';
  let body: { bars?: ServiceBar[] };
  try { body = await response.json() as { bars?: ServiceBar[] }; }
  catch { return symbol + ': the history service sent something unreadable.'; }
  // A sessão pode mudar enquanto o corpo chega, depois da validação dos cabeçalhos.
  if (signal?.aborted) return CANCELLED;
  if (session !== accessSession()) return NO_ACCESS;
  const bars = body.bars ?? [];
  if (!bars.length) return symbol + ': no history for this ticker.';
  return bars.map(bar => ({ date: barDate(bar.time), open: bar.open, high: bar.high,
    low: bar.low, close: bar.close, volume: bar.volume }));
}

export type BacktestRun = {
  ranAt: string;
  /** O primeiro dia da janela: antes dele as barras só aquecem os indicadores. */
  from: string;
  symbols: string[];
  trades: BacktestTrade[];
  stats: StrategyStats;
  /** Os papéis que não deram certo, com o motivo. A corrida não para por causa deles. */
  failures: string[];
};

/* Um papel que falha não derruba a corrida inteira: numa watchlist de cinquenta, um
   sem histórico não pode apagar o resultado dos outros quarenta e nove. O que falhou
   aparece à parte, para o número na tela nunca passar por completo sem ser. */
export async function runBacktest(strategy: Strategy, symbols: readonly string[],
  signal?: AbortSignal, today = new Date()): Promise<BacktestRun | string> {
  if (strategy.mode === 'manual') return 'A manual strategy is measured by its Journal trades, not by a backtest.';
  if (!symbols.length) return 'This strategy has nothing to run on.';
  const session = accessSession();
  const from = windowStart(strategy.window, today);
  const trades: BacktestTrade[] = [];
  const failures: string[] = [];
  const done: string[] = [];
  const report = deliveryGroup('strategy-results');
  for (const symbol of symbols) {
    const bars = await fetchDailyBars(symbol, strategy.window, signal);
    // Uma lista deve pertencer a uma só sessão. Recusa de acesso não é falha do provedor.
    if (signal?.aborted || bars === CANCELLED) return CANCELLED;
    if (session !== accessSession() || bars === NO_ACCESS) return NO_ACCESS;
    report(isCryptoSymbol(historySymbolFor(symbol)) ? 'crypto' : 'stocks',
      typeof bars === 'string' ? 'error' : bars.length ? 'ok' : 'partial');
    if (typeof bars === 'string') { failures.push(bars); continue; }
    const result = runStrategyOn(strategy, symbol, bars, from);
    if (typeof result === 'string') { failures.push(symbol + ': ' + result); continue; }
    trades.push(...result);
    done.push(symbol);
  }
  if (!done.length) return failures[0] ?? 'This strategy could not be tested.';
  trades.sort((a, b) => a.exitDate.localeCompare(b.exitDate) || a.symbol.localeCompare(b.symbol));
  return { ranAt: new Date(today.getTime()).toISOString(), from, symbols: done, trades, stats: strategyStats(trades), failures };
}
