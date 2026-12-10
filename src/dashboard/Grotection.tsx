import { useMemo } from 'react';
import { calendarUTC } from './calendarDates.ts';
import {
  GROTECTION_LEADERS, GROTECTION_STATE, GROTECTION_STATES, GROTECTION_TESTS, MAX_GROTECTION_ROWS, MAX_PERIOD,
  MOVING_AVERAGE_TYPES, defaultGrotection, defaultTest, grotectionBreadth, grotectionReading, testLabel,
} from './grotection.ts';
import type {
  GrotectionPrices, GrotectionReading, GrotectionRow, GrotectionSettings, GrotectionTest, GrotectionTestKind,
} from './grotection.ts';
import { GROTECTION_INDEXES, previewGrotectionPrices, previewMembers } from './grotectionPreview.ts';

const changeDate = new Intl.DateTimeFormat('en-US', { month: '2-digit', day: '2-digit', year: '2-digit', timeZone: 'UTC' });
/** Papéis com menos história que isso não dão média de 200 nem leitura honesta. */
const ENOUGH_BARS = 220;
const MAX_ROW_NAME = 40;

export type GrotectionList = { id: string; name: string; symbols: string[] };
type Universe = { name: string; symbols: string[]; prices: GrotectionPrices; leaders?: string[] };

/** De onde saem os papéis e os preços da caixa. */
function grotectionUniverse(settings: GrotectionSettings, lists: GrotectionList[], prices?: GrotectionPrices): Universe | undefined {
  if (settings.source.kind === 'index') {
    const index = GROTECTION_INDEXES.find(item => item.id === settings.source.id);
    if (!index) return undefined;
    const symbols = previewMembers(index.id, index.members);
    return {
      name: index.name, symbols, prices: previewGrotectionPrices(symbols),
      leaders: settings.leaders ? symbols.slice(0, GROTECTION_LEADERS) : undefined,
    };
  }
  const list = lists.find(item => item.id === settings.source.id);
  if (!list?.symbols.length) return undefined;
  /* Watchlist não tem peso, então não tem líderes. Sem preço de verdade para os papéis dela,
     a caixa mostra a mesma demonstração dos índices. */
  const real = Object.fromEntries(list.symbols
    .map(symbol => [symbol, prices?.[symbol] ?? {}] as const)
    .filter(([, closes]) => Object.keys(closes).length >= ENOUGH_BARS));
  const symbols = Object.keys(real);
  return symbols.length >= 5
    ? { name: list.name, symbols, prices: real }
    : { name: list.name, symbols: list.symbols, prices: previewGrotectionPrices(list.symbols) };
}

export function GrotectionMarker({ settings = defaultGrotection, lists }: {
  settings?: GrotectionSettings;
  lists: GrotectionList[];
}) {
  const name = settings.source.kind === 'index'
    ? GROTECTION_INDEXES.find(item => item.id === settings.source.id)?.name
    : lists.find(item => item.id === settings.source.id)?.name;
  return <small className="seasonality-source">{name ? `${name} · ` : ''}Simulated data</small>;
}

function TestFields({ row, onRow, position }: {
  row: GrotectionRow;
  onRow: (row: GrotectionRow) => void;
  position: number;
}) {
  const test = row.test;
  const level = GROTECTION_TESTS[test.kind].level;
  const setTest = (next: GrotectionTest) => onRow({ ...row, test: next });
  const number = (value: string, min: number, max: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : undefined;
  };
  return <div className="grot-settings-fields">
    <select aria-label={`Row ${position} indicator`} value={test.kind}
      onChange={event => setTest(defaultTest(event.target.value as GrotectionTestKind))}>
      {Object.entries(GROTECTION_TESTS).map(([kind, item]) => <option key={kind} value={kind}>{item.name}</option>)}
    </select>
    <label>Bars
      <input type="number" min={2} max={MAX_PERIOD} step={1} value={test.period}
        aria-label={`Row ${position} bars`} onChange={event => {
          const period = number(event.target.value, 2, MAX_PERIOD);
          if (period !== undefined) setTest({ ...test, period: Math.round(period) });
        }} />
    </label>
    {test.kind === 'average' && <select aria-label={`Row ${position} average type`} value={test.type}
      onChange={event => setTest({ ...test, type: event.target.value as typeof MOVING_AVERAGE_TYPES[number] })}>
      {MOVING_AVERAGE_TYPES.map(type => <option key={type} value={type}>{type.toUpperCase()}</option>)}
    </select>}
    {level && 'level' in test && <label>{level.name}
      <input type="number" min={level.min} max={level.max} step={1} value={test.level}
        aria-label={`Row ${position} ${level.name}`} onChange={event => {
          const value = number(event.target.value, level.min, level.max);
          if (value !== undefined) setTest({ ...test, level: value });
        }} />
    </label>}
  </div>;
}

export function GrotectionSettingsPanel({ settings = defaultGrotection, onSettings, lists }: {
  settings?: GrotectionSettings;
  onSettings: (settings: GrotectionSettings) => void;
  lists: GrotectionList[];
}) {
  const setRow = (id: string, row: GrotectionRow) =>
    onSettings({ ...settings, rows: settings.rows.map(item => item.id === id ? row : item) });
  return <section className="grot-settings" aria-label="Grotection settings">
    <strong>Universe</strong>
    <select aria-label="Index or watchlist" value={`${settings.source.kind}:${settings.source.id}`}
      onChange={event => {
        const [kind, id] = event.target.value.split(/:(.*)/s);
        onSettings({ ...settings, source: { kind: kind === 'list' ? 'list' : 'index', id } });
      }}>
      <optgroup label="Indices">
        {GROTECTION_INDEXES.map(index => <option key={index.id} value={`index:${index.id}`}>{index.name}</option>)}
      </optgroup>
      {!!lists.length && <optgroup label="Watchlists">
        {lists.map(list => <option key={list.id} value={`list:${list.id}`}>{list.name}</option>)}
      </optgroup>}
    </select>
    {settings.source.kind === 'index' && <label className="grot-settings-check">
      <input type="checkbox" checked={settings.leaders}
        onChange={event => onSettings({ ...settings, leaders: event.currentTarget.checked })} />
      Leaders row · the {GROTECTION_LEADERS} largest weights
    </label>}

    <strong>Rows</strong>
    {settings.rows.map((row, index) => <div key={row.id} className="grot-settings-row">
      <div className="grot-settings-name">
        <input aria-label={`Row ${index + 1} name`} placeholder={testLabel(row.test)} maxLength={MAX_ROW_NAME}
          value={row.name ?? ''} onChange={event => {
            const name = event.target.value;
            const { name: _, ...rest } = row;
            setRow(row.id, name ? { ...rest, name } : rest);
          }} />
        <button type="button" className="market-compact-button" aria-label={`Remove row ${index + 1}`}
          disabled={settings.rows.length < 2}
          onClick={() => onSettings({ ...settings, rows: settings.rows.filter(item => item.id !== row.id) })}>
          Remove
        </button>
      </div>
      <TestFields row={row} position={index + 1} onRow={next => setRow(row.id, next)} />
    </div>)}
    <button type="button" className="market-compact-button" disabled={settings.rows.length >= MAX_GROTECTION_ROWS}
      onClick={() => onSettings({
        ...settings,
        rows: [...settings.rows, { id: `row-${Date.now().toString(36)}`, test: defaultTest('average') }],
      })}>Add row</button>
  </section>;
}

function Row({ name, note, reading }: { name: string; note?: string; reading?: GrotectionReading }) {
  return <>
    <div className="grot-name">
      <div>
        <strong>{name}</strong>
        {note && <span className="grot-note">{note}</span>}
        <span className="grot-point">==&gt;</span>
        <em>{reading ? `${Math.round(reading.share)}% · ${reading.above}/${reading.count}` : 'no data'}</em>
      </div>
      {reading?.since && <small data-state={reading.state}>
        {changeDate.format(calendarUTC(reading.since.date))} {GROTECTION_STATE[reading.state].name}
        {' ⇐ '}{GROTECTION_STATE[reading.since.from].name}
      </small>}
    </div>
    {GROTECTION_STATES.map(state => <div key={state} className="grot-cell" data-state={state}
      data-on={reading?.state === state || undefined}>{GROTECTION_STATE[state].arrow}</div>)}
  </>;
}

export function Grotection({ settings = defaultGrotection, lists, prices }: {
  settings?: GrotectionSettings;
  lists: GrotectionList[];
  prices?: GrotectionPrices;
}) {
  const universe = useMemo(() => grotectionUniverse(settings, lists, prices), [settings, lists, prices]);
  const readings = useMemo(() => {
    if (!universe) return undefined;
    const read = (symbols: string[], test: GrotectionTest) =>
      grotectionReading(grotectionBreadth(symbols, universe.prices, test));
    return {
      leaders: universe.leaders && read(universe.leaders, settings.rows[0].test),
      rows: settings.rows.map(row => read(universe.symbols, row.test)),
    };
  }, [universe, settings.rows]);

  if (!universe || !readings) {
    return <p className="grot-empty" role="status">Pick an index or a watchlist with symbols in settings.</p>;
  }
  return <section className="grot" aria-label={`Grotection for ${universe.name}`}>
    <div className="grot-table">
      <span className="grot-th" />
      {GROTECTION_STATES.map(state => <span key={state} className="grot-th" data-state={state}>
        {GROTECTION_STATE[state].name}
      </span>)}
      {readings.leaders && <Row name="Market leaders" reading={readings.leaders}
        note={`top ${GROTECTION_LEADERS} · ${testLabel(settings.rows[0].test)}`} />}
      {settings.rows.map((row, index) => <Row key={row.id} reading={readings.rows[index]}
        name={row.name || testLabel(row.test)} note={row.name ? testLabel(row.test) : undefined} />)}
    </div>
  </section>;
}
