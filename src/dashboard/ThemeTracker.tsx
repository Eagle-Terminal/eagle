import { useMemo, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { watchSymbolsFor } from './marketData.ts';
import type { MarketData, UpdateMarket } from './marketData.ts';
import { rankThemes } from './themeTracker.ts';
import type { ThemeBasket, ThemePeriod, ThemeQuotes, ThemeTrackerSettings } from './themeTracker.ts';

const periods: { period: ThemePeriod; label: string }[] = [
  { period: '1w', label: '1W' }, { period: '1m', label: '1M' }, { period: '3m', label: '3M' }, { period: 'ytd', label: 'YTD' },
];
const percent = new Intl.NumberFormat('en-US', { style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatChange = (change: number | undefined) => change === undefined ? '—' : percent.format(change);
const direction = (change: number | undefined) => !change ? 'flat' : change > 0 ? 'up' : 'down';

export function ThemeTrackerPeriods({ period, onPeriod }: { period: ThemePeriod; onPeriod: (period: ThemePeriod) => void }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const daily = period === 'today' || period === 'since-open';

  return <div className="theme-tracker-periods" role="group" aria-label="Theme Tracker period">
    <button type="button" className="market-compact-button" data-current={daily} aria-haspopup="menu" aria-expanded={!!anchor}
      onClick={event => setAnchor(anchor ? null : event.currentTarget)}>
      {period === 'since-open' ? 'Since Open' : 'Today'} <span aria-hidden="true">▾</span>
    </button>
    {periods.map(item => <button key={item.period} type="button" className="market-compact-button" data-current={period === item.period}
      aria-pressed={period === item.period} onClick={() => onPeriod(item.period)}>{item.label}</button>)}
    {anchor && <ActionMenu anchor={anchor} label="Daily period" onClose={() => setAnchor(null)}>
      {(['today', 'since-open'] as const).map(item => <button key={item} type="button" role="menuitemradio" aria-checked={period === item}
        onClick={() => { onPeriod(item); setAnchor(null); }}>{item === 'today' ? 'Today' : 'Since Open'}</button>)}
    </ActionMenu>}
  </div>;
}

export function ThemeTrackerSettingsPanel({ data, settings, onSettings, update }: {
  data: MarketData;
  settings: ThemeTrackerSettings;
  onSettings: (settings: ThemeTrackerSettings) => void;
  update: UpdateMarket;
}) {
  const [watchlistId, setWatchlistId] = useState('');
  const linked = data.lists.filter(list => data.themeWatchlists?.includes(list.id));
  const available = data.lists.filter(list => !data.themeWatchlists?.includes(list.id));
  const canAdd = available.some(list => list.id === watchlistId);

  return <section className="theme-tracker-settings" aria-label="Manage themes">
    <strong>Manage themes</strong>
    <label className="theme-tracker-setting-row">
      <input type="checkbox" checked={settings.showBuiltIn} onChange={event => onSettings({ ...settings, showBuiltIn: event.currentTarget.checked })} />
      Eagle themes
    </label>
    {linked.map(list => <div key={list.id} className="theme-tracker-setting-row">
      <span>{list.name}</span>
      <button type="button" className="market-compact-button" aria-label={`Remove theme ${list.name}`} onClick={() => {
        void update(current => ({ ...current, themeWatchlists: current.themeWatchlists?.filter(id => id !== list.id) }));
      }}>Remove</button>
    </div>)}
    <div className="theme-tracker-setting-row">
      <select aria-label="Watchlist for theme" value={canAdd ? watchlistId : ''} onChange={event => setWatchlistId(event.currentTarget.value)}>
        <option value="">Select watchlist</option>
        {available.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
      </select>
      <button type="button" className="market-compact-button" disabled={!canAdd} onClick={() => {
        void update(current => current.lists.some(list => list.id === watchlistId) && !current.themeWatchlists?.includes(watchlistId)
          ? { ...current, themeWatchlists: [...(current.themeWatchlists ?? []), watchlistId] } : current);
        setWatchlistId('');
      }}>Add theme</button>
    </div>
  </section>;
}

export function ThemeTracker({ builtIn, quotes, data, settings, selected, selectSymbol }: {
  builtIn: readonly ThemeBasket[];
  quotes: ThemeQuotes;
  data: MarketData;
  settings: ThemeTrackerSettings;
  selected: string | null;
  selectSymbol: (ticker: string) => void;
}) {
  const [themeId, setThemeId] = useState<string>();
  const [checked, setChecked] = useState(new Set<string>());
  const rows = useMemo(() => {
    const custom = data.lists.filter(list => data.themeWatchlists?.includes(list.id)).map(list => ({
      id: 'watchlist:' + list.id, name: list.name, symbols: watchSymbolsFor(data, { kind: 'list', id: list.id }),
    }));
    return rankThemes(settings.showBuiltIn ? [...builtIn, ...custom] : custom, quotes, settings.period);
  }, [builtIn, data, quotes, settings.period, settings.showBuiltIn]);
  const theme = rows.find(row => row.id === themeId);
  const max = rows.reduce((scale, row) => Math.max(scale, Math.abs(row.change ?? 0)), 0);

  return <section className="theme-tracker" aria-label="Theme Tracker">
    {theme && <header className="theme-tracker-drill">
      <button type="button" className="market-compact-button" aria-label="Back to themes" onClick={() => setThemeId(undefined)}>←</button>
      <strong title={theme.name}>{theme.name}</strong>
      <span data-direction={direction(theme.change)}>{formatChange(theme.change)}</span>
    </header>}
    <div className="theme-tracker-scroll" key={theme?.id ?? 'ranking'}>
      {theme ? theme.members.map(({ symbol, change }, index) => <div className="theme-tracker-member" key={symbol} data-selected={symbol === selected}>
        <input type="checkbox" aria-label={`Select ${symbol}`} checked={checked.has(symbol)} onChange={event => {
          const isChecked = event.currentTarget.checked;
          setChecked(current => {
            const next = new Set(current);
            if (isChecked) next.add(symbol); else next.delete(symbol);
            return next;
          });
        }} />
        <button type="button" aria-pressed={symbol === selected} onClick={() => selectSymbol(symbol)} onKeyDown={event => {
          const next = theme.members[index + 1];
          if (event.key !== ' ' || !next) return;
          event.preventDefault();
          selectSymbol(next.symbol);
          event.currentTarget.parentElement?.nextElementSibling?.querySelector('button')?.focus();
        }}>{symbol}</button>
        <span data-direction={direction(change)}>{formatChange(change)}</span>
      </div>) : rows.map(row => <button key={row.id} type="button" className="theme-tracker-row"
        onClick={() => { setThemeId(row.id); setChecked(new Set()); }}>
        <span title={row.name}>{row.name}</span>
        <span className="theme-tracker-track" aria-hidden="true">
          <span data-direction={direction(row.change)} style={{ width: (max ? Math.abs(row.change ?? 0) / max * 100 : 0) + '%' }} />
        </span>
        <span data-direction={direction(row.change)}>{formatChange(row.change)}</span>
      </button>)}
    </div>
    <footer>{theme ? `${theme.members.length} stocks` : `${rows.length} results`}</footer>
  </section>;
}
