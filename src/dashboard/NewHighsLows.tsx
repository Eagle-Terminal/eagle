import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { FlagIcon } from './MarketFlags.tsx';
import type { MarketData, UpdateMarket } from './marketData.ts';
import { extremeFilters, extremeLevels, marketExtremes, rankExtremes } from './newHighsLows.ts';
import type { DailyMarketHistory, ExtremeFilter, ExtremeLevel, NewHighsLowsSettings } from './newHighsLows.ts';
import { NewHighsLowsActions } from './NewHighsLowsActions.tsx';
import { WatchActionIcon } from './WatchActionIcon.tsx';

const filterFields = Object.keys(extremeFilters) as ExtremeFilter[];
const levelFields = Object.keys(extremeLevels) as ExtremeLevel[];
const levelNames: Record<ExtremeLevel, string> = {
  sector: 'Sectors', industry: 'Industries', industryGroup: 'Groups', subIndustry: 'Sub Industries',
};
const percent = (value: number) => Math.round(value) + '%';
type SymbolMenu = MenuAnchor & { symbol: string };

type PanelSettings = { settings: NewHighsLowsSettings; onSettings: (settings: NewHighsLowsSettings) => void };

export function NewHighsLowsFilter({ settings, onSettings }: PanelSettings) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const count = Object.values(settings.filters).filter(range => range.some(value => value !== null)).length;

  function setFilter(field: ExtremeFilter, index: 0 | 1, value: number) {
    const range: [number | null, number | null] = [...(settings.filters[field] ?? [null, null])];
    range[index] = Number.isFinite(value) && value >= 0 ? value : null;
    onSettings({ ...settings, filters: { ...settings.filters, [field]: range } });
  }

  return <>
    <button type="button" className="market-compact-button market-extremes-filter" aria-label="Filter"
      title={count ? `Filter (${count} active)` : 'Filter'} aria-haspopup="dialog" aria-expanded={Boolean(anchor)}
      onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>
      <WatchActionIcon kind="screener" />{count > 0 && <span>{count}</span>}
    </button>
    {anchor && <ActionMenu anchor={anchor} label="New Highs / Lows filters" dialog alignEnd onClose={() => setAnchor(undefined)}>
      <div className="market-popup-editor market-extremes-filter-form">
        <strong>Filters</strong>
        {filterFields.map(field => <fieldset key={field}>
          <legend>{extremeFilters[field]}</legend>
          {(['Min', 'Max'] as const).map((label, index) => <label key={label}>{label}
            <input type="number" min="0" step="any" aria-label={extremeFilters[field] + ' ' + label} placeholder="Any"
              value={settings.filters[field]?.[index] ?? ''}
              onChange={event => setFilter(field, index === 0 ? 0 : 1, event.currentTarget.valueAsNumber)} />
          </label>)}
        </fieldset>)}
        <button type="button" onClick={() => onSettings({ ...settings, filters: {} })}>Reset</button>
      </div>
    </ActionMenu>}
  </>;
}

export function NewHighsLows({ bars, companies, data, selected, selectSymbol, update, settings, onSettings }: PanelSettings & {
  bars: DailyMarketHistory;
  companies: MarketData['companies'];
  data: MarketData;
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  update: UpdateMarket;
}) {
  const [menu, setMenu] = useState<SymbolMenu>();
  const { highs, lows, hasHistory } = useMemo(() => marketExtremes(bars, settings.filters), [bars, settings.filters]);
  const sides = [
    { direction: 'up', label: 'New Highs', rank: 'Leading', count: highs.length, categories: rankExtremes(highs, companies, settings.level) },
    { direction: 'down', label: 'New Lows', rank: 'Lagging', count: lows.length, categories: rankExtremes(lows, companies, settings.level) },
  ] as const;
  const total = highs.length + lows.length;
  return <div className="market-extremes">
    <section className="market-extremes-summary" aria-label="New highs and lows totals">
      <div className="market-extremes-balance" data-empty={total === 0}>
        <div className="market-extremes-split" aria-hidden="true">
          {total > 0 && sides.map(side => <span key={side.direction} data-trend={side.direction} style={{ flexGrow: side.count }} />)}
        </div>
        <div className="market-extremes-totals">
          {sides.map(side => <span key={side.direction} data-trend={side.direction}>
            {side.label} <strong>{side.count}</strong>
          </span>)}
        </div>
      </div>
      <div className="market-extremes-sides">
        {sides.map(side => <div key={side.direction} data-trend={side.direction}>
          <strong>{side.rank} {levelNames[settings.level]}</strong>
          {side.categories.slice(0, 3).map(category => <div className="market-extremes-row" key={category.name}>
            <span title={category.name}>{category.name}</span><span>{percent(category.share)}</span>
          </div>)}
        </div>)}
      </div>
    </section>
    <div className="market-tools market-extremes-levels" role="group" aria-label="Classification">
      {levelFields.map(level => <button key={level} type="button" aria-pressed={settings.level === level}
        onClick={() => onSettings({ ...settings, level })}>{extremeLevels[level]}</button>)}
    </div>
    {total === 0 && <p className="empty-list">{hasHistory ? 'No matching highs or lows.' : 'No 52-week history available.'}</p>}
    {total > 0 && <div className="market-extremes-sides market-extremes-results">
      {sides.map(side => <section key={side.direction} aria-label={side.label} data-trend={side.direction}>
        {side.categories.map(category => <div key={category.name} className="market-extremes-category">
          <div className="market-extremes-row market-extremes-category-title">
            <strong title={category.name}>{category.name}</strong><span>{category.symbols.length} · {percent(category.share)}</span>
          </div>
          {settings.view === 'chart' ? <div className="market-extremes-meter" aria-hidden="true">
            <div style={{ width: category.share + '%' }} />
          </div> : <ExtremeSymbols key={settings.level} symbols={category.symbols} flags={data.flags}
            selected={selected} selectSymbol={selectSymbol} menu={menu} setMenu={setMenu} />}
        </div>)}
      </section>)}
    </div>}
    {menu && <NewHighsLowsActions key={menu.symbol} request={menu} data={data} update={update} close={() => setMenu(undefined)} />}
  </div>;
}

function ExtremeSymbols({ symbols, flags, selected, selectSymbol, menu, setMenu }: {
  symbols: string[];
  flags: MarketData['flags'];
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  menu?: SymbolMenu;
  setMenu: (menu?: SymbolMenu) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState(Infinity);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const element = list.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view?.ResizeObserver) return;
    const observer = new view.ResizeObserver(([entry]) => {
      const style = view.getComputedStyle(element);
      const pitch = parseFloat(style.getPropertyValue('--extreme-chip-width')) + parseFloat(style.columnGap);
      const columns = Math.max(1, Math.floor((entry.contentRect.width + parseFloat(style.columnGap)) / pitch));
      setSlots(columns + Math.max(1, Math.floor(columns / 2)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const overflow = symbols.length > slots;
  const visible = overflow && !expanded ? symbols.slice(0, slots - 1) : symbols;
  return <div ref={list} className="market-extremes-symbols">
    {visible.map(symbol => <div key={symbol} className="market-extremes-symbol">
      <button type="button" className="market-compact-button" title={symbol} aria-pressed={symbol === selected} onClick={() => selectSymbol(symbol)}>
        {flags?.[symbol] && <span data-flag={flags[symbol]}><FlagIcon /></span>}<span>{symbol}</span>
      </button>
      <button type="button" className="market-compact-button market-plus" aria-haspopup="menu"
        aria-label={'Actions for ' + symbol} aria-expanded={menu?.symbol === symbol}
        onClick={event => setMenu(menu?.anchor === event.currentTarget ? undefined : { anchor: event.currentTarget, symbol })}>+</button>
    </div>)}
    {overflow && <button type="button" className="market-compact-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? '−' : '+' + (symbols.length - visible.length)}
    </button>}
  </div>;
}
