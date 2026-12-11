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
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const range = settings.staticRange;
  const preset = range?.kind === 'recent' && !range.custom ? STATIC_PRESETS.find(([_, years, months, days]) =>
    range.years === years && range.months === months && range.days === days)?.[0] : undefined;
  const save = (staticRange: StaticRange | undefined) => change(current => ({ ...current, staticRange }));
  const periods: readonly Timeframe[] = STATIC_PERIODS.includes(settings.timeframe as typeof STATIC_PERIODS[number])
    ? STATIC_PERIODS : [...STATIC_PERIODS, settings.timeframe];

  return <div className="chart-static-tools" role="group" aria-label="Static chart range">
    <label className="chart-static-period">Period<select value={settings.timeframe}
      onChange={event => change(current => ({ ...current, timeframe: event.target.value as Timeframe }))}>
      {periods.map(id => <option key={id} value={id}>{id === '12M' ? 'Yearly' : timeframeInfo(id).name}</option>)}
    </select></label>
    <button type="button" aria-haspopup="dialog" aria-expanded={!!anchor}
      onClick={event => setAnchor(anchor ? null : event.currentTarget)}>Range</button>
    {anchor && <ActionMenu anchor={anchor} alignEnd label="Chart range" dialog onClose={() => setAnchor(null)}>
      <div className="chart-static-range">
        <label>Range<select value={preset ?? range?.kind ?? 'current'} onChange={event => {
          const mode = event.target.value;
          const recent = STATIC_PRESETS.find(item => item[0] === mode);
          if (mode === 'current') save(undefined);
          else if (mode === 'fill') save(DEFAULT_STATIC_RANGE);
          else if (mode === 'dates') save(defaultStaticDates(bars));
          else if (recent) save({ kind: 'recent', years: recent[1], months: recent[2], days: recent[3] });
          else save(range?.kind === 'recent' ? { ...range, custom: true } : { kind: 'recent', years: 0, months: 2, days: 0, custom: true });
        }}>
          <option value="current">Current view</option>
          <option value="fill">Fill the chart</option>
          {STATIC_PRESETS.map(([label]) => <option key={label}>{label}</option>)}
          <option value="recent">Predefined range</option>
          <option value="dates">Select start/end</option>
        </select></label>
        {range?.kind === 'recent' && !preset && ([['years', 'Years', 100], ['months', 'Months', 120], ['days', 'Days', 3650]] as const).map(([field, label, max]) =>
          <label key={field}>{label}<input type="number" min={0} max={max} value={range[field]} onChange={event => {
            const value = event.target.valueAsNumber;
            if (Number.isInteger(value) && value >= 0 && value <= max) save({ ...range, [field]: value });
          }} /></label>)}
        {range?.kind === 'dates' && <>
          <label>Start<input type="date" value={range.start} max={range.end} onChange={event => {
            const start = event.target.value;
            if (start && start <= range.end) save({ ...range, start });
          }} /></label>
          <label>End<input type="date" value={range.end} min={range.start} onChange={event => {
            const end = event.target.value;
            if (end && end >= range.start) save({ ...range, end });
          }} /></label>
        </>}
      </div>
    </ActionMenu>}
  </div>;
}
