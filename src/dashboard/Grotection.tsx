import { useMemo } from 'react';
import { calendarUTC } from './calendarDates.ts';
import {
  GROTECTION_LEADERS, GROTECTION_STATE, GROTECTION_STATES, GROTECTION_TESTS, MAX_GROTECTION_ROWS, MAX_PERIOD,
  MOVING_AVERAGE_TYPES, defaultGrotection, defaultTest, grotectionBreadth, grotectionReading, testLabel,
} from './grotection.ts';
import type {
  IndexComposition, GrotectionPrices, GrotectionReading, GrotectionRow, GrotectionSettings, GrotectionTest, GrotectionTestKind,
} from './grotection.ts';
const GROTECTION_INDEXES = [
  { id: 'SPY', name: 'S&P 500' }, { id: 'QQQ', name: 'Nasdaq 100' },
  { id: 'DIA', name: 'Dow 30' }, { id: 'IWM', name: 'Russell 2000' },
] as const;

const changeDate = new Intl.DateTimeFormat('en-US', { month: '2-digit', day: '2-digit', year: '2-digit', timeZone: 'UTC' });

export type GrotectionList = { id: string; name: string; symbols: string[] };
type Universe = { name: string; symbols: string[]; prices: GrotectionPrices; leaders?: string[]; total: number; latest: string };

/** De onde saem os papéis e os preços da caixa. */
export function grotectionUniverse(settings: GrotectionSettings, lists: GrotectionList[], prices?: GrotectionPrices,
  indices?: IndexComposition): Universe | undefined {
  const { kind, id } = settings.source;
  const index = kind === 'index' ? indices?.[id] : undefined;
  const list = kind === 'list' ? lists.find(item => item.id === id) : undefined;
  const name = list?.name ?? GROTECTION_INDEXES.find(item => item.id === id)?.name;
  const members = index?.symbols ?? list?.symbols;
  if (!name || !members?.length || !prices) return undefined;
  const latest = members.reduce((date, symbol) => Object.keys(prices[symbol] ?? {})
    .reduce((latest, day) => day > latest ? day : latest, date), '');
  const symbols = members.filter(ticker => prices[ticker]?.[latest] > 0);
  if (symbols.length < 5) return undefined;
  // The Dow is price weighted. Current capitalization does not establish index weights for the other three.
  const leaders = settings.leaders && id === 'DIA' && index?.total === 30 && symbols.length === 30
    ? [...symbols].sort((a, b) => prices[b][latest] - prices[a][latest]).slice(0, GROTECTION_LEADERS) : undefined;
  return { name, symbols, prices, leaders, latest, total: index?.total ?? members.length };
}

export function GrotectionMarker({ settings = defaultGrotection, lists }: {
  settings?: GrotectionSettings;
  lists: GrotectionList[];
}) {
  const name = settings.source.kind === 'index'
    ? GROTECTION_INDEXES.find(item => item.id === settings.source.id)?.name
    : lists.find(item => item.id === settings.source.id)?.name;
  return <small className="seasonality-source">{name}</small>;
}

function TestFields({ row, onRow, position, onRemove }: {
  row: GrotectionRow;
  onRow: (row: GrotectionRow) => void;
  position: number;
  onRemove?: () => void;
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
    <button type="button" className="market-compact-button" aria-label={`Remove row ${position}`}
      disabled={!onRemove} onClick={onRemove}>Remove</button>
  </div>;
}

export function GrotectionSettingsPanel({ settings = defaultGrotection, onSettings, lists, indices }: {
  indices?: IndexComposition;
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
      <optgroup label="Indices · current members">
        {GROTECTION_INDEXES.map(({ id, name }) => {
          const index = indices?.[id];
          return <option key={id} disabled={!index} value={`index:${id}`}>
            {name}{index ? ` · ${index.symbols.length}/${index.total}` : ' · unavailable'}
          </option>;
        })}
      </optgroup>
      {!!lists.length && <optgroup label="Watchlists">
        {lists.map(list => <option key={list.id} value={`list:${list.id}`}>{list.name}</option>)}
      </optgroup>}
    </select>
    {settings.source.kind === 'index' && <label className="grot-settings-check">
      <input type="checkbox" checked={settings.leaders && settings.source.id === 'DIA'} disabled={settings.source.id !== 'DIA'}
        onChange={event => onSettings({ ...settings, leaders: event.currentTarget.checked })} />
      Leaders row · {settings.source.id === 'DIA' ? `the ${GROTECTION_LEADERS} largest weights` : 'weights unavailable'}
    </label>}

    <strong>Rows</strong>
    {settings.rows.map((row, index) => <TestFields key={row.id} row={row} position={index + 1}
      onRow={next => setRow(row.id, next)}
      onRemove={settings.rows.length < 2 ? undefined
        : () => onSettings({ ...settings, rows: settings.rows.filter(item => item.id !== row.id) })} />)}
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

export function Grotection({ settings = defaultGrotection, lists, prices, indices }: {
  indices?: IndexComposition;
  settings?: GrotectionSettings;
  lists: GrotectionList[];
  prices?: GrotectionPrices;
}) {
  const universe = useMemo(() => grotectionUniverse(settings, lists, prices, indices), [settings, lists, prices, indices]);
  const readings = useMemo(() => {
    if (!universe) return undefined;
    const read = (symbols: string[], test: GrotectionTest) => {
      const reading = grotectionReading(grotectionBreadth(symbols, universe.prices, test));
      return reading && reading.count >= 5 && reading.date === universe.latest ? reading : undefined;
    };
    return {
      leaders: universe.leaders && read(universe.leaders, settings.rows[0].test),
      rows: settings.rows.map(row => read(universe.symbols, row.test)),
    };
  }, [universe, settings.rows]);

  if (!universe || !readings) {
    return <p className="grot-empty" role="status">{settings.source.kind === 'index' && !indices?.[settings.source.id]
      ? 'Index constituents unavailable. Choose a watchlist in settings.'
      : 'At least 5 symbols with aligned daily prices are required.'}</p>;
  }
  return <section className="grot" aria-label={`Grotection for ${universe.name}`}>
    <div className="grot-table">
      <span className="grot-th" title={settings.source.kind === 'index' ? 'Daily prices · current index members' : 'Daily prices · list members'}>
        {universe.symbols.length}/{universe.total}
      </span>
      {GROTECTION_STATES.map(state => <span key={state} className="grot-th" data-state={state}>
        {GROTECTION_STATE[state].name}
      </span>)}
      {readings.leaders && <Row name="Market leaders" reading={readings.leaders}
        note={`top ${GROTECTION_LEADERS} · ${testLabel(settings.rows[0].test)}`} />}
      {settings.rows.map((row, index) => <Row key={row.id} reading={readings.rows[index]}
        name={testLabel(row.test)} />)}
    </div>
  </section>;
}
