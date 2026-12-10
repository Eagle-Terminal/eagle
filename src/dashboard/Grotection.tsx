import { useMemo } from 'react';
import { calendarUTC } from './calendarDates.ts';
import {
  GROTECTION_GROW, GROTECTION_HORIZONS, GROTECTION_PROTECT, GROTECTION_STATE, GROTECTION_STATES,
  MOVING_AVERAGE_PERIODS, MOVING_AVERAGE_TYPES, averageLabel, defaultGrotection, grotectionBreadth, grotectionReading,
} from './grotection.ts';
import type {
  GrotectionHorizon, GrotectionPrices, GrotectionReading, GrotectionSettings, MovingAverage,
} from './grotection.ts';
import { GROTECTION_INDEXES, previewGrotectionPrices, previewMembers } from './grotectionPreview.ts';

const changeDate = new Intl.DateTimeFormat('en-US', { month: '2-digit', day: '2-digit', year: '2-digit', timeZone: 'UTC' });
/** Papéis com menos história que isso não dão média de 200 nem leitura honesta. */
const ENOUGH_BARS = 220;
const LEADERS = 10;

type Universe = { symbols: string[]; prices: GrotectionPrices; leaders?: string[]; name: string };

export function GrotectionControls({ settings = defaultGrotection, onSettings, lists }: {
  settings?: GrotectionSettings;
  onSettings: (settings: GrotectionSettings) => void;
  lists: { id: string; name: string; symbols: string[] }[];
}) {
  return <>
    <select className="market-compact-button" aria-label="Grotection universe"
      value={`${settings.source.kind}:${settings.source.id}`}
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
    <small className="seasonality-source">Simulated data</small>
  </>;
}

function AverageChoice({ average, onAverage, horizon }: {
  average: MovingAverage;
  onAverage: (average: MovingAverage) => void;
  horizon: string;
}) {
  return <span className="grot-average">
    (
    <select aria-label={`${horizon} moving average period`} value={average.period}
      style={{ width: `${String(average.period).length * 0.56 + 0.1}em` }}
      onChange={event => onAverage({ ...average, period: Number(event.target.value) })}>
      {MOVING_AVERAGE_PERIODS.map(period => <option key={period} value={period}>{period}</option>)}
    </select>
    <select aria-label={`${horizon} moving average type`} value={average.type} style={{ width: '1.85em' }}
      onChange={event => onAverage({ ...average, type: event.target.value as MovingAverage['type'] })}>
      {MOVING_AVERAGE_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
    </select>
    )
  </span>;
}

function Row({ name, average, reading, children }: {
  name: string;
  average?: string;
  reading?: GrotectionReading;
  children?: React.ReactNode;
}) {
  return <>
    <div className="grot-name">
      <div>
        <strong>{name}</strong>
        {children ?? <span className="grot-average">({average})</span>}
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

export function Grotection({ settings = defaultGrotection, onSettings, lists, prices }: {
  settings?: GrotectionSettings;
  onSettings: (settings: GrotectionSettings) => void;
  lists: { id: string; name: string; symbols: string[] }[];
  prices?: GrotectionPrices;
}) {
  const universe = useMemo<Universe | undefined>(() => {
    if (settings.source.kind === 'index') {
      const index = GROTECTION_INDEXES.find(item => item.id === settings.source.id);
      if (!index) return undefined;
      const symbols = previewMembers(index.id, index.members);
      return { name: index.name, symbols, prices: previewGrotectionPrices(symbols), leaders: symbols.slice(0, LEADERS) };
    }
    const list = lists.find(item => item.id === settings.source.id);
    if (!list?.symbols.length) return undefined;
    /* Watchlist não tem peso, então não tem líderes. Sem preço de verdade para os papéis
       dela, a caixa mostra a mesma demonstração dos índices. */
    const real = Object.fromEntries(list.symbols
      .map(symbol => [symbol, prices?.[symbol] ?? {}] as const)
      .filter(([, closes]) => Object.keys(closes).length >= ENOUGH_BARS));
    const symbols = Object.keys(real);
    return symbols.length >= 5
      ? { name: list.name, symbols, prices: real }
      : { name: list.name, symbols: list.symbols, prices: previewGrotectionPrices(list.symbols) };
  }, [settings.source, lists, prices]);

  const readings = useMemo(() => {
    if (!universe) return undefined;
    const read = (symbols: string[], average: MovingAverage) =>
      grotectionReading(grotectionBreadth(symbols, universe.prices, average));
    return {
      leaders: universe.leaders && read(universe.leaders, settings.short),
      short: read(universe.symbols, settings.short),
      medium: read(universe.symbols, settings.medium),
      long: read(universe.symbols, settings.long),
    };
  }, [universe, settings.short, settings.medium, settings.long]);

  if (!universe || !readings) {
    return <p className="grot-empty" role="status">Pick an index or a watchlist with symbols.</p>;
  }
  const setAverage = (horizon: GrotectionHorizon) => (average: MovingAverage) =>
    onSettings({ ...settings, [horizon]: average });
  return <section className="grot" aria-label={`Grotection for ${universe.name}`}>
    <div className="grot-table" role="table">
      <span className="grot-th" />
      {GROTECTION_STATES.map(state => <span key={state} className="grot-th" data-state={state}>
        {GROTECTION_STATE[state].name}
      </span>)}
      {readings.leaders && <Row name="Market leaders" reading={readings.leaders}
        average={`top ${LEADERS} · ${averageLabel(settings.short)}`} />}
      {GROTECTION_HORIZONS.map(({ key, name }) => <Row key={key} name={name} reading={readings[key]}>
        <AverageChoice horizon={name} average={settings[key]} onAverage={setAverage(key)} />
      </Row>)}
    </div>
    <p className="grot-source">
      {universe.name} · {universe.symbols.length} symbols · {GROTECTION_GROW}% and up is grow,
      {' '}{GROTECTION_PROTECT}% and down is protect
    </p>
  </section>;
}
