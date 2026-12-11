import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { ChartSettings } from './chartSettings.ts';
import { defaultStaticDates, DEFAULT_STATIC_RANGE, STATIC_PERIODS, STATIC_PRESETS } from './staticChart.ts';
import type { StaticRange } from './staticChart.ts';
import { timeframeInfo } from './timeframes.ts';
import type { Timeframe } from './timeframes.ts';

export function StaticChartControls({ settings, bars, change }: {
  settings: ChartSettings; bars: readonly { time: number }[];
  change: (patch: (current: ChartSettings) => ChartSettings) => void;
}) {
  const [menu, setMenu] = useState<{ anchor: HTMLButtonElement; edit?: 'recent' | 'dates' } | null>(null);
  const range = settings.staticRange;
  const preset = range?.kind === 'recent' && !range.custom ? STATIC_PRESETS.find(([_, years, months, days]) =>
    range.years === years && range.months === months && range.days === days)?.[0] : undefined;
  const save = (staticRange: StaticRange | undefined) => change(current => ({ ...current, staticRange }));
  const periods: readonly Timeframe[] = STATIC_PERIODS.includes(settings.timeframe as typeof STATIC_PERIODS[number])
    ? STATIC_PERIODS : [...STATIC_PERIODS, settings.timeframe];

  function option(label: string, selected: boolean, select: () => void) {
    return <button key={label} type="button" role="menuitemradio" aria-checked={selected} tabIndex={-1}
      onClick={select}>{label}</button>;
  }

  return <div className="chart-static-tools" role="group" aria-label="Static chart range">
    <label className="chart-static-period">Period<select value={settings.timeframe}
      onChange={event => change(current => ({ ...current, timeframe: event.target.value as Timeframe }))}>
      {periods.map(id => <option key={id} value={id}>{id === '12M' ? 'Yearly' : timeframeInfo(id).name}</option>)}
    </select></label>
    <button type="button" aria-haspopup={menu?.edit ? 'dialog' : 'menu'} aria-expanded={!!menu}
      onClick={event => setMenu(menu ? null : { anchor: event.currentTarget })}>Range</button>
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
        {option('Current view', !range, () => choose(undefined))}
        {option('Fill the chart', range?.kind === 'fill', () => choose(DEFAULT_STATIC_RANGE))}
        {STATIC_PRESETS.map(([label, years, months, days]) =>
          option(label, preset === label, () => choose({ kind: 'recent', years, months, days })))}
        <hr className="action-menu-divider" />
        {option('Predefined range', range?.kind === 'recent' && !preset, () => edit('recent'))}
        {option('Select start/end', range?.kind === 'dates', () => edit('dates'))}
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
