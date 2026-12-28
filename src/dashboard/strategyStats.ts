// Apart from the backtest: the saved workspace validates its columns with this and must not bring the Pine engine along.
export type BacktestTrade = {
  symbol: string;
  entryDate: string; entryPrice: number;
  exitDate: string; exitPrice: number;
  /** Resultado da operação em por cento, sempre do ponto de vista comprado. */
  percent: number;
  /** Fechada pelo fim da janela, e não pela regra de saída. */
  open?: true;
};

export const round = (value: number) => Math.round(value * 1e6) / 1e6;

export type StrategyStats = {
  trades: number; wins: number; losses: number;
  /** Por cento de acerto, 0 a 100. */
  winRate: number;
  avgWin: number; avgLoss: number;
  /** Ganho médio dividido pela perda média. Sem perda nenhuma, não tem conta: undefined. */
  riskReward?: number;
  /** Resultado do período somando um trade sobre o outro, em por cento. */
  profit: number;
  /** Maior queda do pico ao vale da curva de capital, em por cento. */
  maxDrawdown: number;
  best: number; worst: number;
};

export const emptyStats: StrategyStats = { trades: 0, wins: 0, losses: 0, winRate: 0, avgWin: 0, avgLoss: 0,
  profit: 0, maxDrawdown: 0, best: 0, worst: 0 };

/* As métricas das duas caixas saem daqui: a de resultados corta os trades por período
   e pede isto de cada corte. */
export function strategyStats(trades: readonly BacktestTrade[]): StrategyStats {
  if (!trades.length) return emptyStats;
  const wins = trades.filter(trade => trade.percent > 0);
  const losses = trades.filter(trade => trade.percent < 0);
  const sum = (list: readonly BacktestTrade[]) => list.reduce((total, trade) => total + trade.percent, 0);
  let equity = 1, peak = 1, drawdown = 0;
  for (const trade of trades) {
    equity *= 1 + trade.percent / 100;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, (peak - equity) / peak * 100);
  }
  const avgWin = wins.length ? sum(wins) / wins.length : 0;
  const avgLoss = losses.length ? Math.abs(sum(losses)) / losses.length : 0;
  return {
    trades: trades.length, wins: wins.length, losses: losses.length,
    winRate: round(wins.length / trades.length * 100),
    avgWin: round(avgWin), avgLoss: round(avgLoss),
    riskReward: avgLoss ? round(avgWin / avgLoss) : undefined,
    profit: round((equity - 1) * 100),
    maxDrawdown: round(drawdown),
    best: round(Math.max(...trades.map(trade => trade.percent))),
    worst: round(Math.min(...trades.map(trade => trade.percent))),
  };
}
