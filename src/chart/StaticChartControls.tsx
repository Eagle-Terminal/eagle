import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { ChartSettings } from './chartSettings.ts';
import { defaultStaticDates, DEFAULT_STATIC_RANGE, STATIC_PERIODS, STATIC_PRESETS } from './staticChart.ts';
import type { StaticRange } from './staticChart.ts';
import { timeframeInfo } from './timeframes.ts';
import type { Timeframe } from './timeframes.ts';

const RANGE_LABELS = {
  current: 'Current view',
  fill: 'Fill the chart',
  recent: 'Predefined range',
  dates: 'Select start/end',
};

export function StaticChartControls({ settings, bars, change }: {
  settings: ChartSettings; bars: readonly { time: number }[];
  change: (patch: (current: ChartSettings) => ChartSettings) => void;
}) {
  const [menu, setMenu] = useState<{ anchor: HTMLButtonElement; edit?: 'recent' | 'dates' } | null>(null);
  const range = settings.staticRange;
  const preset = range?.kind === 'recent' && !range.custom ? STATIC_PRESETS.find(([_, years, months, days]) =>
    range.years === years && range.months === months && range.days === days)?.[0] : undefined;
  const selectedRange = preset ?? RANGE_LABELS[range?.kind ?? 'current'];
  const save = (staticRange: StaticRange | undefined) => change(current => ({ ...current, staticRange }));
  const periods: readonly Timeframe[] = STATIC_PERIODS.includes(settings.timeframe as typeof STATIC_PERIODS[number])
    ? STATIC_PERIODS : [...STATIC_PERIODS, settings.timeframe];

  function option(label: string, select: () => void) {
    return <button key={label} type="button" role="menuitemradio" aria-checked={label === selectedRange} tabIndex={-1}
      onClick={select}>{label}</button>;
  }

  return <div className="chart-static-tools" role="group" aria-label="Static chart range">
    <label className="chart-static-field">Period<select value={settings.timeframe}
      onChange={event => {
        const timeframe = event.currentTarget.value as Timeframe;
        change(current => ({ ...current, timeframe }));
      }}>
      {periods.map(id => <option key={id} value={id}>{id === '12M' ? 'Yearly' : timeframeInfo(id).name}</option>)}
    </select></label>
    <div className="chart-static-field">
      <span aria-hidden="true">Range</span>
      <button type="button" aria-label={`Range: ${selectedRange}`} aria-haspopup={menu?.edit ? 'dialog' : 'menu'} aria-expanded={!!menu}
        onClick={event => setMenu(menu ? null : { anchor: event.currentTarget })}>{selectedRange}</button>
    </div>
    {menu && <ActionMenu key={menu.edit ?? 'options'} anchor={menu.anchor} alignEnd label="Chart range"
      dialog={!!menu.edit} onClose={() => setMenu(null)}>
      {menu.edit ? <div className="chart-static-range">
        {menu.edit === 'recent' && range?.kind === 'recent' && ([['years', 'Years', 100], ['months', 'Months', 120], ['days', 'Days', 3650]] as const).map(([field, label, max]) =>
          <label key={field}>{label}<input type="number" min={0} max={max} value={range[field]} onChange={event => {
            const value = event.target.valueAsNumber;
            if (Number.isInteger(value) && value >= 0 && value <= max) save({ ...range, [field]: value });
          }} /></label>)}
        {menu.edit === 'dates' && range?.kind === 'dates' && <>
          <label>Start<input type="date" value={range.start} max={range.end} onChange={event => {
            const start = event.target.value;
            if (start && start <= range.end) save({ ...range, start });
          }} /></label>
          <label>End<input type="date" value={range.end} min={range.start} onChange={event => {
            const end = event.target.value;
            if (end && end >= range.start) save({ ...range, end });
          }} /></label>
        </>}
      </div> : <>
        {option(RANGE_LABELS.current, () => choose(undefined))}
        {option(RANGE_LABELS.fill, () => choose(DEFAULT_STATIC_RANGE))}
        {STATIC_PRESETS.map(([label, years, months, days]) =>
          option(label, () => choose({ kind: 'recent', years, months, days })))}
        <hr className="action-menu-divider" />
        {option(RANGE_LABELS.recent, () => edit('recent'))}
        {option(RANGE_LABELS.dates, () => edit('dates'))}
      </>}
    </ActionMenu>}
  </div>;

  function choose(selected: StaticRange | undefined) {
    save(selected);
    setMenu(null);
    menu?.anchor.focus({ preventScroll: true });
  }

  function edit(kind: 'recent' | 'dates') {
    if (!menu) return;
    if (kind === 'dates') {
      if (range?.kind !== 'dates') save(defaultStaticDates(bars));
    } else if (range?.kind !== 'recent' || !range.custom) {
      save(range?.kind === 'recent' ? { ...range, custom: true } :
        { kind: 'recent', years: 0, months: 2, days: 0, custom: true });
    }
    setMenu({ ...menu, edit: kind });
  }
}
