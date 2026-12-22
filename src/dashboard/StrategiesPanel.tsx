import { useId, useMemo, useState } from 'react';
import type { ApplyAction } from '../useWorkspace.ts';
import { emptyStrategy, MAX_STRATEGIES, MAX_STRATEGY_RULES, RULE_OPS, STRATEGY_MODES, strategySummary,
  validStrategy, windowText, WINDOW_UNITS } from './strategies.ts';
import type { Strategy, StrategyMode, StrategyRule, StrategyUniverse, WindowUnit } from './strategies.ts';
import type { WatchList } from './marketData.ts';
import { runBacktest } from './backtestHistory.ts';
import type { BacktestRun } from './backtestHistory.ts';

const modeNames: Record<StrategyMode, string> = { rules: 'Rules', code: 'Code', manual: 'Manual' };
const modeHints: Record<StrategyMode, string> = {
  rules: 'Build the entry and exit from Eagle metrics and indicators.',
  code: 'Eagle script: the first plot is the entry signal, the second the exit.',
  manual: 'Discretionary: the results come from the trades in your Journal.',
};
const newRule = (): StrategyRule => ({ left: 'close', op: '>', right: 'sma(200)' });
const sinal = (value: number) => (value > 0 ? '+' : '') + value.toFixed(2) + '%';

/* O resumo da corrida em uma linha. A caixa de resultados é que abre isto por período;
   aqui cabe só o bastante para a pessoa ver se vale olhar. */
function RunCell({ run }: { run: BacktestRun | string | undefined }) {
  if (run === undefined) return <span className="strategy-idle">Not tested yet</span>;
  if (typeof run === 'string') return <span className="strategy-error-cell" title={run}>{run}</span>;
  if (!run.stats.trades) return <span className="strategy-idle">No trades in this window</span>;
  const { trades, winRate, profit, maxDrawdown } = run.stats;
  return <span title={'Since ' + run.from + (run.failures.length ? ' · ' + run.failures.join(' · ') : '')}>
    {trades} {trades === 1 ? 'trade' : 'trades'} · {winRate.toFixed(0)}% win ·{' '}
    <b data-tone={profit > 0 ? 'up' : profit < 0 ? 'down' : undefined}>{sinal(profit)}</b> · {maxDrawdown.toFixed(1)}% DD
    {run.failures.length ? ' · ' + run.failures.length + ' skipped' : ''}
  </span>;
}

/** Onde o backtest roda, em uma linha, para a coluna da lista. */
function universeText(universe: StrategyUniverse, lists: readonly WatchList[]) {
  if (universe.kind === 'symbol') return universe.symbol;
  return lists.find(list => list.id === universe.id)?.name ?? 'Watchlist';
}

function RuleRows({ rules, label, onChange }: {
  rules: readonly StrategyRule[]; label: string; onChange: (rules: StrategyRule[]) => void;
}) {
  const edit = (index: number, change: Partial<StrategyRule>) =>
    onChange(rules.map((rule, i) => i === index ? { ...rule, ...change } : rule));
  return <fieldset className="strategy-rules">
    <legend>{label}</legend>
    {rules.map((rule, index) => <div key={index} className="strategy-rule">
      <input value={rule.left} aria-label={`${label} rule ${index + 1} left side`} maxLength={120}
        onChange={event => edit(index, { left: event.target.value })} />
      <select value={rule.op} aria-label={`${label} rule ${index + 1} comparison`}
        onChange={event => edit(index, { op: event.target.value as StrategyRule['op'] })}>
        {RULE_OPS.map(op => <option key={op} value={op}>{op}</option>)}
      </select>
      <input value={rule.right} aria-label={`${label} rule ${index + 1} right side`} maxLength={120}
        onChange={event => edit(index, { right: event.target.value })} />
      <button type="button" className="market-compact-button" aria-label={`Remove ${label.toLowerCase()} rule ${index + 1}`}
        onClick={() => onChange(rules.filter((_, i) => i !== index))}>×</button>
    </div>)}
    {rules.length < MAX_STRATEGY_RULES && <button type="button" className="market-compact-button market-plus"
      onClick={() => onChange([...rules, newRule()])}>Add rule</button>}
  </fieldset>;
}

function StrategyEditor({ draft, lists, onChange, onSave, onCancel, error }: {
  draft: Strategy; lists: readonly WatchList[]; error: string;
  onChange: (draft: Strategy) => void; onSave: () => void; onCancel: () => void;
}) {
  const id = useId();
  /* Trocar de jeito limpa o que o jeito novo não carrega: é o que o modelo aceita, e
     guardar regra numa estratégia de código seria guardar regra que ninguém executa. */
  const setMode = (mode: StrategyMode) => onChange(mode === 'rules'
    ? { ...draft, mode, code: '', entry: draft.entry.length ? draft.entry : [newRule()] }
    : { ...draft, mode, entry: [], exit: [], code: mode === 'code' ? draft.code : '' });
  return <form className="strategy-editor" onSubmit={event => { event.preventDefault(); onSave(); }}>
    <label className="strategy-field" htmlFor={id + 'name'}>Name
      <input id={id + 'name'} value={draft.name} maxLength={80} autoFocus
        onChange={event => onChange({ ...draft, name: event.target.value })} />
    </label>

    <div className="strategy-modes" role="group" aria-label="How the strategy works">
      {STRATEGY_MODES.map(mode => <button key={mode} type="button" className="market-compact-button"
        data-active={draft.mode === mode || undefined} aria-pressed={draft.mode === mode}
        onClick={() => setMode(mode)}>{modeNames[mode]}</button>)}
    </div>
    <p className="strategy-hint">{modeHints[draft.mode]}</p>

    {draft.mode === 'rules' && <>
      <RuleRows rules={draft.entry} label="Entry" onChange={entry => onChange({ ...draft, entry })} />
      <RuleRows rules={draft.exit} label="Exit" onChange={exit => onChange({ ...draft, exit })} />
    </>}

    {draft.mode === 'code' && <label className="strategy-field" htmlFor={id + 'code'}>Code
      <textarea id={id + 'code'} value={draft.code} rows={8} spellCheck={false}
        placeholder={'indicator("My strategy")\nplot(close > ta.sma(close, 200))\nplot(close < ta.sma(close, 200))'}
        onChange={event => onChange({ ...draft, code: event.target.value })} />
    </label>}

    {/* O universo e a janela não valem para a discricionária: os trades dela já
        aconteceram, e quem diz quais são é o Journal. */}
    {draft.mode !== 'manual' && <>
      <div className="strategy-field">Runs on
        <div className="strategy-universe">
          <select value={draft.universe.kind} aria-label="Backtest universe"
            onChange={event => onChange({ ...draft, universe: event.target.value === 'symbol'
              ? { kind: 'symbol', symbol: draft.universe.kind === 'symbol' ? draft.universe.symbol : '' }
              : { kind: 'watchlist', id: lists[0]?.id ?? '' } })}>
            <option value="symbol">One ticker</option>
            <option value="watchlist">A whole watchlist</option>
          </select>
          {draft.universe.kind === 'symbol'
            ? <input value={draft.universe.symbol} aria-label="Ticker" maxLength={12}
              onChange={event => onChange({ ...draft, universe: { kind: 'symbol', symbol: event.target.value.toUpperCase() } })} />
            : <select value={draft.universe.id} aria-label="Watchlist"
              onChange={event => onChange({ ...draft, universe: { kind: 'watchlist', id: event.target.value } })}>
              {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
            </select>}
        </div>
      </div>

      <div className="strategy-field">History
        <div className="strategy-window">
          <input type="number" min={1} max={draft.window.unit === 'years' ? 50 : 600} value={draft.window.amount}
            aria-label="How much history" onChange={event => onChange({ ...draft,
              window: { ...draft.window, amount: Math.trunc(Number(event.target.value)) || 1 } })} />
          <select value={draft.window.unit} aria-label="History unit"
            onChange={event => onChange({ ...draft, window: { ...draft.window, unit: event.target.value as WindowUnit } })}>
            {WINDOW_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
          </select>
        </div>
      </div>
    </>}

    {error && <p className="strategy-error" role="alert">{error}</p>}
    <div className="strategy-editor-actions">
      <button type="submit" className="market-compact-button" data-active>Save</button>
      <button type="button" className="market-compact-button" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

/* A watchlist de estratégias. Apertar numa linha escolhe a estratégia, e as outras
   caixas da mesma bandeira de cor passam a mostrar aquela — é o mesmo caminho que o
   ticker já faz entre os painéis. A estratégia é criada e editada aqui, e em mais
   lugar nenhum: ela não é um projeto do Builder. */
export function StrategiesPanel({ strategies, lists, selected, onSelect, apply, symbol }: {
  strategies: readonly Strategy[];
  lists: readonly WatchList[];
  selected: string | null;
  onSelect: (id: string) => void;
  apply: ApplyAction;
  symbol: string | null;
}) {
  const [draft, setDraft] = useState<Strategy>();
  const [error, setError] = useState('');
  /* O resultado fica na tela, e não na conta: a corrida é sobre o preço de hoje e
     envelhece sozinha. Quem guarda resultado por período é a caixa de resultados. */
  const [runs, setRuns] = useState<Record<string, BacktestRun | string>>({});
  const [running, setRunning] = useState<string>();
  const sorted = useMemo(() => [...strategies].sort((a, b) => a.name.localeCompare(b.name)), [strategies]);
  const full = strategies.length >= MAX_STRATEGIES;

  function start(item?: Strategy) {
    setError('');
    if (item) { setDraft(item); return; }
    const novo = emptyStrategy(crypto.randomUUID(), '', symbol ?? '', new Date().toISOString());
    setDraft({ ...novo, entry: [newRule()] });
  }

  async function save() {
    if (!draft) return;
    const next = { ...draft, name: draft.name.trim(), updated: new Date().toISOString() };
    if (!validStrategy(next)) {
      setError(!next.name ? 'Give the strategy a name.'
        : next.mode === 'rules' && !next.entry.length ? 'Add at least one entry rule.'
          : next.mode === 'code' && !next.code.trim() ? 'Write the strategy code.'
            : 'Check the universe and the history window.');
      return;
    }
    const saved = await apply({ type: 'update-strategies', update: current => {
      const index = current.findIndex(item => item.id === next.id);
      if (index < 0) return current.length >= MAX_STRATEGIES ? current : [...current, next];
      return current.map((item, i) => i === index ? next : item);
    } });
    if (!saved) { setError('This strategy could not be saved.'); return; }
    setDraft(undefined);
    onSelect(next.id);
  }

  async function run(item: Strategy) {
    setRunning(item.id);
    const universe = item.universe;
    const symbols = universe.kind === 'symbol' ? [universe.symbol].filter(Boolean)
      : lists.find(list => list.id === universe.id)?.symbols ?? [];
    const result = await runBacktest(item, symbols);
    setRuns(current => ({ ...current, [item.id]: result }));
    setRunning(undefined);
  }

  const remove = (item: Strategy) => void apply({ type: 'update-strategies',
    update: current => current.filter(entry => entry.id !== item.id) });

  if (draft) return <div className="strategies-panel">
    <StrategyEditor draft={draft} lists={lists} error={error} onChange={setDraft} onSave={save}
      onCancel={() => { setDraft(undefined); setError(''); }} />
  </div>;

  return <div className="strategies-panel">
    <div className="market-tools strategies-tools">
      <button type="button" className="market-compact-button market-plus" onClick={() => start()}
        disabled={full} title={full ? 'You have reached ' + MAX_STRATEGIES + ' strategies.' : undefined}>New strategy</button>
    </div>
    {sorted.length ? <table aria-label="Strategies">
      <thead><tr>
        <th scope="col">Name</th><th scope="col">Rules</th><th scope="col">Runs on</th><th scope="col">History</th><th scope="col">Last run</th><th scope="col" aria-label="Actions" />
      </tr></thead>
      <tbody>{sorted.map(item => <tr key={item.id} className="market-stock-row" data-selected={selected === item.id || undefined}
        onClick={() => onSelect(item.id)}>
        <th scope="row">{item.name}</th>
        <td className="strategy-summary">{strategySummary(item)}</td>
        <td className="strategy-universe-cell">{item.mode === 'manual' ? 'Journal' : universeText(item.universe, lists)}</td>
        <td className="strategy-window-cell">{item.mode === 'manual' ? '—' : windowText(item.window)}</td>
        <td className="strategy-run">{item.mode === 'manual'
          ? <span className="strategy-idle">From your Journal</span>
          : running === item.id ? <span className="strategy-idle">Running…</span> : <RunCell run={runs[item.id]} />}</td>
        <td className="market-stock-actions">
          {item.mode !== 'manual' && <button type="button" className="market-compact-button" aria-label={`Run ${item.name}`}
            disabled={!!running} onClick={event => { event.stopPropagation(); void run(item); }}>Run</button>}
          <button type="button" className="market-compact-button" aria-label={`Edit ${item.name}`}
            onClick={event => { event.stopPropagation(); start(item); }}>Edit</button>
          <button type="button" className="market-compact-button" aria-label={`Delete ${item.name}`}
            onClick={event => { event.stopPropagation(); remove(item); }}>Delete</button>
        </td>
      </tr>)}</tbody>
    </table> : <p className="market-table-empty">No strategies yet. Create one to backtest it or to follow it by hand.</p>}
  </div>;
}
