import { useId, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { ApplyAction } from '../useWorkspace.ts';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { useWatchDrag } from './watchDrag.ts';
import { MetricGroup } from './MetricGroups.tsx';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { clampColumn, emptyStrategy, MAX_STRATEGIES, MAX_STRATEGY_RULES, RULE_OPS, STRATEGY_COLUMN_NAMES,
  STRATEGY_COLUMN_GROUPS, STRATEGY_COLUMN_SHORT, STRATEGY_MODES, strategyColumnWidth, strategySummary, validStrategy, windowShort,
  WINDOW_UNITS } from './strategies.ts';
import type { Strategy, StrategyColumn, StrategyColumnState, StrategyMode, StrategyRule, StrategyUniverse,
  WindowUnit } from './strategies.ts';
import type { WatchList } from './marketData.ts';
import { runBacktest } from './backtestHistory.ts';

const modeNames: Record<StrategyMode, string> = { rules: 'Rules', code: 'Code', manual: 'Manual' };
const modeHints: Record<StrategyMode, string> = {
  rules: 'Build the entry and exit from Eagle metrics and indicators.',
  code: 'Eagle script: the first plot is the entry signal, the second the exit.',
  manual: 'Discretionary: the results come from the trades in your Journal.',
};
const newRule = (): StrategyRule => ({ left: 'close', op: '>', right: 'sma(200)' });
/* Uma casa decimal, e nenhuma quando o número passa de cem: num backtest a diferença
   entre 249,4% e 249% não decide nada, e a coluna é estreita. */
const sinal = (value: number) =>
  (value > 0 ? '+' : '') + value.toFixed(Math.abs(value) < 100 ? 1 : 0) + '%';

/** O que o traço quer dizer, que numa coluna estreita só cabe no hover. */
function cellTitle(item: Strategy, erro: string | undefined, rodando: boolean) {
  if (rodando) return 'Running…';
  if (erro) return erro;
  if (item.mode === 'manual') return 'Measured by the Journal trades tagged with this strategy.';
  const run = item.lastRun;
  if (!run) return 'Not tested yet.';
  if (!run.trades) return `Ran on ${run.at.slice(0, 10)}: no trades since ${run.from}.`;
  return `${run.trades} ${run.trades === 1 ? 'trade' : 'trades'} since ${run.from}, ` +
    `${run.winRate.toFixed(0)}% win. Ran on ${run.at.slice(0, 10)}.`;
}

/** Onde o backtest roda, em uma palavra, para a coluna estreita da lista. */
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

/* A watchlist de estratégias. A lista é a mesma do menu de watchlists: uma linha por
   estratégia, nome à esquerda e os números à direita, para caber numa caixa estreita.
   Apertar numa linha escolhe a estratégia, e as outras caixas da mesma bandeira de cor
   passam a mostrar aquela — é o mesmo caminho que o ticker já faz entre os painéis.
   A estratégia é criada e editada aqui, e em mais lugar nenhum. */
export function StrategiesPanel({ strategies, lists, selected, onSelect, apply, symbol, columns, onColumns }: {
  strategies: readonly Strategy[];
  lists: readonly WatchList[];
  selected: string | null;
  onSelect: (id: string) => void;
  apply: ApplyAction;
  symbol: string | null;
  columns: readonly StrategyColumnState[];
  onColumns: (columns: StrategyColumnState[]) => void;
}) {
  const [draft, setDraft] = useState<Strategy>();
  const [error, setError] = useState('');
  const [running, setRunning] = useState<string>();
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement }>();
  const [metrics, setMetrics] = useState<HTMLElement>();
  /* Enquanto arrasta, a largura vive aqui: gravar a cada pixel escreveria no espaço de
     trabalho dezenas de vezes por segundo. Só ao soltar é que vira estado salvo. */
  const [metricQuery, setMetricQuery] = useState('');
  const [fechados, setFechados] = useState<string[]>([]);
  const busca = normalizeSearch(metricQuery);
  const [preview, setPreview] = useState<{ id: StrategyColumn; width: number }>();
  const resizing = useRef<{ id: StrategyColumn; pointerId: number; x: number; width: number; scale: number }>(null);
  const drag = useWatchDrag();

  const largura = (column: StrategyColumnState) =>
    preview?.id === column.id ? preview.width : strategyColumnWidth(column);

  const defineLargura = (id: StrategyColumn, width: number) =>
    onColumns(columns.map(column => column.id === id ? { ...column, width } : column));

  /* Reordenar é tirar da posição antiga e pôr do lado pedido da coluna alvo. */
  function mover(from: StrategyColumn, to: StrategyColumn, side: 'before' | 'after' | 'inside') {
    const resto = columns.filter(column => column.id !== from);
    const movida = columns.find(column => column.id === from);
    const alvo = resto.findIndex(column => column.id === to);
    if (!movida || alvo < 0) return;
    const at = side === 'before' ? alvo : alvo + 1;
    onColumns([...resto.slice(0, at), movida, ...resto.slice(at)]);
  }

  function comecaLargura(event: PointerEvent<HTMLButtonElement>, column: StrategyColumnState) {
    if (event.button !== 0 || resizing.current) return;
    event.preventDefault();
    event.stopPropagation();
    const alca = event.currentTarget;
    // A grade do dash tem zoom; sem a escala o ponteiro anda mais que a coluna.
    const scale = alca.getBoundingClientRect().width / alca.offsetWidth;
    resizing.current = { id: column.id, pointerId: event.pointerId, x: event.clientX,
      width: strategyColumnWidth(column), scale: Number.isFinite(scale) && scale > 0 ? scale : 1 };
    alca.setPointerCapture(event.pointerId);
  }

  function mexeLargura(event: PointerEvent<HTMLButtonElement>, phase: 'move' | 'save' | 'cancel') {
    const inicio = resizing.current;
    if (!inicio || inicio.pointerId !== event.pointerId) return;
    const width = clampColumn(inicio.width + (event.clientX - inicio.x) / inicio.scale);
    if (phase === 'move') { setPreview({ id: inicio.id, width }); return; }
    resizing.current = null;
    setPreview(undefined);
    if (phase === 'save' && width !== inicio.width) defineLargura(inicio.id, width);
  }
  const sorted = useMemo(() => [...strategies].sort((a, b) => a.name.localeCompare(b.name)), [strategies]);
  const full = strategies.length >= MAX_STRATEGIES;

  function start(item?: Strategy) {
    setError('');
    if (item) { setDraft(item); return; }
    const novo = emptyStrategy(crypto.randomUUID(), '', symbol ?? '', new Date().toISOString());
    setDraft({ ...novo, entry: [newRule()] });
  }

  const change = (next: Strategy) => apply({ type: 'update-strategies', update: current => {
    const index = current.findIndex(item => item.id === next.id);
    if (index < 0) return current.length >= MAX_STRATEGIES ? current : [...current, next];
    return current.map((item, i) => i === index ? next : item);
  } });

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
    if (!await change(next)) { setError('This strategy could not be saved.'); return; }
    setDraft(undefined);
    onSelect(next.id);
  }

  /* O resultado é gravado na estratégia, e não só na tela: a pergunta "quanto ela fez
     até agora" tem de ter resposta assim que a página abre. */
  async function run(item: Strategy) {
    setRunning(item.id);
    setFailed(current => { const next = { ...current }; delete next[item.id]; return next; });
    const universe = item.universe;
    const symbols = universe.kind === 'symbol' ? [universe.symbol].filter(Boolean)
      : lists.find(list => list.id === universe.id)?.symbols ?? [];
    const result = await runBacktest(item, symbols);
    if (typeof result === 'string') setFailed(current => ({ ...current, [item.id]: result }));
    else {
      const { stats } = result;
      await change({ ...item, lastRun: { at: result.ranAt, from: result.from, trades: stats.trades,
        winRate: stats.winRate, profit: stats.profit, maxDrawdown: stats.maxDrawdown,
        symbols: result.symbols.length, skipped: result.failures.length } });
    }
    setRunning(undefined);
  }

  const remove = (item: Strategy) => void apply({ type: 'update-strategies',
    update: current => current.filter(entry => entry.id !== item.id) });

  if (draft) return <div className="strategies-panel">
    <StrategyEditor draft={draft} lists={lists} error={error} onChange={setDraft} onSave={save}
      onCancel={() => { setDraft(undefined); setError(''); }} />
  </div>;

  const open = menu && strategies.find(item => item.id === menu.id);
  return <div className="strategies-panel">
    <div className="market-tree-row strategies-tools">
      <button type="button" className="market-compact-button strategies-new" disabled={full}
        onClick={() => start()}>New strategy</button>
    </div>

    <div className="market-tree-row strategies-columns">
      {columns.map(column => {
        const nome = STRATEGY_COLUMN_NAMES[column.id];
        return <span key={column.id} className="strategy-cell strategy-column" style={{ width: largura(column) }}
          {...drag.drop(`column:${column.id}`, source => source.kind === 'column' && source.id !== column.id,
            (source, side) => mover(source.id as StrategyColumn, column.id, side), 'horizontal')}>
          <span className="strategy-column-label" title={nome} {...drag.drag('column', column.id)}>
            {STRATEGY_COLUMN_SHORT[column.id]}
          </span>
          <button type="button" className="market-column-resize" aria-label={`Resize column ${nome}`} title={`Resize column ${nome}`}
            onPointerDown={event => comecaLargura(event, column)}
            onPointerMove={event => mexeLargura(event, 'move')}
            onPointerUp={event => mexeLargura(event, 'save')}
            onPointerCancel={event => mexeLargura(event, 'cancel')}
            onLostPointerCapture={event => mexeLargura(event, 'cancel')}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              defineLargura(column.id, clampColumn(largura(column) + (event.key === 'ArrowRight' ? 8 : -8)));
            }} />
        </span>;
      })}
      <button type="button" className="market-compact-button market-plus" aria-label="Add metric" title="Add metric"
        aria-haspopup="menu" aria-expanded={!!metrics}
        onClick={event => setMetrics(metrics ? undefined : event.currentTarget)}>+</button>
    </div>

    {sorted.map(item => {
      const run = item.lastRun;
      const erro = failed[item.id];
      const rodando = running === item.id;
      const onde = item.mode === 'manual' ? 'Journal' : universeText(item.universe, lists);
      return <div key={item.id} className="market-tree-row strategy-row" data-active={selected === item.id || undefined}>
        {columns.map(column => {
          if (column.id === 'name') return <button key="name" type="button" style={{ width: largura(column) }}
            className="strategy-cell strategies-row-name" onClick={() => onSelect(item.id)}
            title={erro ?? strategySummary(item)}>{item.name}</button>;
          if (column.id === 'universe') return <span key="universe" style={{ width: largura(column) }}
            className="strategy-cell strategy-on" title={onde}>{onde}</span>;
          return <span key={column.id} className="strategy-cell" style={{ width: largura(column) }}
            title={cellTitle(item, erro, rodando)}
            data-tone={column.id === 'profit' && run?.trades ? (run.profit > 0 ? 'up' : run.profit < 0 ? 'down' : undefined) : undefined}>
            {column.id === 'history' ? (item.mode === 'manual' ? '—' : windowShort(item.window))
              /* Sem trade nenhum não há resultado: um "0.00%" aqui se leria como estratégia
                 que ficou no zero, quando ela não chegou a entrar. */
              : rodando ? '…' : erro ? '!' : !run?.trades ? '—'
                : column.id === 'profit' ? sinal(run.profit) : run.maxDrawdown.toFixed(1) + '%'}
          </span>;
        })}
        <MoreActionsButton label={`Options for ${item.name}`} expanded={menu?.id === item.id}
          onClick={event => setMenu(menu?.id === item.id ? undefined : { id: item.id, anchor: event.currentTarget })} />
      </div>;
    })}

    {!sorted.length && <p className="market-table-empty">No strategies yet. Use + to create one.</p>}

    {open && menu && <ActionMenu anchor={menu.anchor} alignEnd label={`Options for ${open.name}`}
      onClose={() => setMenu(undefined)}>
      {open.mode !== 'manual' && <button type="button" role="menuitem" tabIndex={-1} disabled={!!running}
        onClick={() => { setMenu(undefined); void run(open); }}>Run backtest</button>}
      <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => { setMenu(undefined); start(open); }}>Edit</button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-remove"
        onClick={() => { setMenu(undefined); remove(open); }}>Delete</button>
      {failed[open.id] && <p className="strategy-error" role="alert">{failed[open.id]}</p>}
      {open.lastRun && <p className="strategy-run-note">
        {open.lastRun.trades} {open.lastRun.trades === 1 ? 'trade' : 'trades'} · {open.lastRun.winRate.toFixed(0)}% win
        {' · since ' + open.lastRun.from}
        {open.lastRun.skipped ? ' · ' + open.lastRun.skipped + ' skipped' : ''}
      </p>}
    </ActionMenu>}

    {metrics && <ActionMenu anchor={metrics} alignEnd label="Add metric" maxHeight={280}
      onClose={() => { setMetrics(undefined); setMetricQuery(''); }}
      pinnedHeader={<div className="picker-header">
        <SearchField label="Search metrics" placeholder="Search" value={metricQuery} onChange={setMetricQuery} />
      </div>}>
      {STRATEGY_COLUMN_GROUPS.map(({ name, columns: doGrupo }) => {
        const achados = doGrupo.filter(id => !busca || normalizeSearch(STRATEGY_COLUMN_NAMES[id]).includes(busca));
        if (!achados.length) return null;
        return <MetricGroup key={name} name={name} count={achados.length}
          expanded={!!busca || !fechados.includes(name)}
          toggle={() => busca ? setMetricQuery('') : setFechados(current =>
            current.includes(name) ? current.filter(group => group !== name) : [...current, name])}>
          {achados.map(id => {
            const posta = columns.some(item => item.id === id);
            return <button key={id} type="button" role="menuitemcheckbox" aria-checked={posta} tabIndex={-1}
              onClick={() => onColumns(posta ? columns.filter(item => item.id !== id) : [...columns, { id }])}>
              {posta ? '✓ ' : ''}{STRATEGY_COLUMN_NAMES[id]}
            </button>;
          })}
        </MetricGroup>;
      })}
    </ActionMenu>}
  </div>;
}
