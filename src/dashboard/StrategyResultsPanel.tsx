import { useEffect, useMemo, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { runBacktest } from './backtestHistory.ts';
import type { BacktestRun } from './backtestHistory.ts';
import type { StrategyStats } from './strategyStats.ts';
import { ColumnStrip, useColumnSizing } from './panelColumns.tsx';
import type { ColumnState } from './panelColumns.tsx';
import { clampResultColumn, RESULT_COLUMN_GROUPS, RESULT_COLUMN_NAMES, RESULT_COLUMN_SHORT,
  RESULT_PERIOD_NAMES, RESULT_PERIODS, resultColumnWidth, resultRows } from './strategyResults.ts';
import type { ResultColumn, ResultPeriod } from './strategyResults.ts';
import type { Strategy } from './strategies.ts';
import type { WatchList } from './marketData.ts';

/* Os resultados da estratégia que está escolhida na bandeira desta cor. As linhas são
   os períodos, as colunas são as métricas, e quem escolhe o tamanho do período é a
   pessoa: ano, mês ou semana. */

const porCento = (value: number) =>
  (value > 0 ? '+' : '') + value.toFixed(Math.abs(value) < 100 ? 1 : 0) + '%';

/** Quais colunas ficam verdes no lucro e vermelhas no prejuízo. */
const COM_SINAL: readonly ResultColumn[] = ['profit', 'avgWin', 'avgLoss', 'best', 'worst'];

function cellText(column: ResultColumn, stats: StrategyStats) {
  switch (column) {
    case 'trades': return String(stats.trades);
    case 'wins': return String(stats.wins);
    case 'losses': return String(stats.losses);
    case 'winRate': return stats.winRate.toFixed(0) + '%';
    /* Sem perda nenhuma no período não há divisão a fazer, e escrever um número grande
       ali faria parecer que a conta existiu. */
    case 'riskReward': return stats.riskReward === undefined ? '—' : stats.riskReward.toFixed(2);
    case 'drawdown': return stats.maxDrawdown.toFixed(1) + '%';
    case 'profit': return porCento(stats.profit);
    case 'avgWin': return porCento(stats.avgWin);
    case 'avgLoss': return porCento(stats.avgLoss);
    case 'best': return porCento(stats.best);
    case 'worst': return porCento(stats.worst);
    default: return '';
  }
}

const tone = (column: ResultColumn, stats: StrategyStats) => {
  if (!COM_SINAL.includes(column)) return undefined;
  const value = column === 'profit' ? stats.profit : column === 'avgWin' ? stats.avgWin
    : column === 'avgLoss' ? stats.avgLoss : column === 'best' ? stats.best : stats.worst;
  return value > 0 ? 'up' : value < 0 ? 'down' : undefined;
};

export function StrategyResultsPanel({ strategy, lists, columns, onColumns, period, onPeriod }: {
  /** A estratégia da bandeira desta cor, se houver alguma escolhida. */
  strategy: Strategy | undefined;
  lists: readonly WatchList[];
  columns: readonly ColumnState<ResultColumn>[];
  onColumns: (columns: ColumnState<ResultColumn>[]) => unknown;
  period: ResultPeriod;
  onPeriod: (period: ResultPeriod) => void;
}) {
  const [run, setRun] = useState<BacktestRun>();
  const [erro, setErro] = useState('');
  const [rodando, setRodando] = useState(false);
  const [menu, setMenu] = useState<HTMLElement>();

  const colunas = useColumnSizing<ResultColumn>({ columns, onColumns, widthOf: resultColumnWidth, clamp: clampResultColumn });

  const universe = strategy?.universe;
  const symbols = useMemo(() => {
    if (!universe) return [];
    return universe.kind === 'symbol' ? [universe.symbol].filter(Boolean)
      : lists.find(list => list.id === universe.id)?.symbols ?? [];
  }, [universe, lists]);

  /* Roda sozinha quando a estratégia escolhida muda, ou quando ela é editada: a caixa
     existe para mostrar o resultado sem ninguém pedir duas vezes. A corrida anterior é
     abandonada, senão a resposta lenta de uma estratégia velha chegaria por cima. */
  // "updated" muda em toda edição, janela inclusive, então ele já cobre as regras e a janela.
  const marca = strategy && `${strategy.id}|${strategy.updated}|${symbols.join(',')}`;
  useEffect(() => {
    setRun(undefined);
    setErro('');
    if (!strategy || strategy.mode === 'manual' || !symbols.length) return;
    const parar = new AbortController();
    setRodando(true);
    void runBacktest(strategy, symbols, parar.signal).then(result => {
      if (parar.signal.aborted) return;
      if (typeof result === 'string') setErro(result); else setRun(result);
      setRodando(false);
    });
    return () => { parar.abort(); setRodando(false); };
    // A marca junta tudo que muda o resultado; as peças soltas mudariam de identidade a cada render.
  }, [marca]);

  const linhas = useMemo(() => run ? resultRows(run.trades, period) : [], [run, period]);

  const recado = !strategy ? 'Pick a strategy in the Strategies box of this flag colour.'
    : strategy.mode === 'manual' ? 'A manual strategy is measured by its Journal trades, not by a backtest.'
    : !symbols.length ? 'This strategy has nothing to run on.'
    : rodando ? 'Running…'
    : erro ? erro
    : !linhas.length ? 'No trades in this window.'
    : '';

  return <div className="strategy-results">
    <div className="market-tree-row strategies-tools">
      <span className="strategy-results-name" title={strategy ? strategy.name : undefined}>
        {strategy ? strategy.name : 'No strategy'}
      </span>
      <button type="button" className="market-compact-button strategy-results-period"
        aria-label="Result period" title="Result period" aria-haspopup="menu" aria-expanded={!!menu}
        onClick={event => setMenu(menu ? undefined : event.currentTarget)}>
        {RESULT_PERIOD_NAMES[period]}
      </button>
    </div>

    <ColumnStrip<ResultColumn> sizing={colunas}
      names={RESULT_COLUMN_NAMES} short={RESULT_COLUMN_SHORT} groups={RESULT_COLUMN_GROUPS}
      className="strategies-columns" cellClass="strategy-cell" />

    {linhas.map(linha => <div key={linha.key} className="market-tree-row strategy-row">
      {colunas.list.map(column => <span key={column.id} className="strategy-cell"
        style={{ width: colunas.width(column) }}
        title={column.id === 'period' ? linha.label : `${RESULT_COLUMN_NAMES[column.id]} · ${linha.label}`}
        data-tone={tone(column.id, linha.stats)}>
        {column.id === 'period' ? linha.label : cellText(column.id, linha.stats)}
      </span>)}
    </div>)}

    {recado && <p className="market-table-empty">{recado}</p>}
    {!recado && run && run.failures.length > 0 && <p className="strategy-run-note">
      {run.failures.length} {run.failures.length === 1 ? 'symbol' : 'symbols'} skipped.
    </p>}

    {menu && <ActionMenu anchor={menu} alignEnd label="Result period" onClose={() => setMenu(undefined)}>
      {RESULT_PERIODS.map(id => <button key={id} type="button" role="menuitemradio" tabIndex={-1}
        aria-checked={period === id} onClick={() => { onPeriod(id); setMenu(undefined); }}>
        {RESULT_PERIOD_NAMES[id]}
      </button>)}
    </ActionMenu>}
  </div>;
}
