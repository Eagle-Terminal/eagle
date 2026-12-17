import { useEffect, useMemo, useRef, useState } from 'react';
import { ChartTemplates } from './ChartTemplates.tsx';
import { BubbleChartPicker } from './BubbleChartPicker.tsx';
import { historyPilot } from '../chart/historyPilot.ts';
import { bubbleSourceGroups, chartMetrics } from './bubbleChart.ts';
import { HEAT_FIELDS, heatGroups, heatLayout, heatMapSymbols, heatMapView, isHeatField } from './heatMap.ts';
import type { HeatField, HeatIndustry, HeatMapSettings, HeatMapView, HeatRect, HeatSector } from './heatMap.ts';
import type { MarketData } from './marketData.ts';

type HeatMapProps = {
  data: MarketData;
  settings?: HeatMapSettings;
  onSettings: (settings: HeatMapSettings) => void;
};

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const shortPercent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const fieldOptions = Object.entries(HEAT_FIELDS).map(([key, name]) => ({ key, name }));
const format = (field: HeatField, value?: number) => value === undefined ? '—' :
  field === 'PCT_D' || field === 'PCT_WTD' ? shortPercent.format(value) + '%' :
    field === 'DIVIDEND_YIELD' || field === 'RUN_RATE_50D' ? compact.format(value) + '%' : compact.format(value);

export function HeatMapToolbar({ data, settings, onSettings }: HeatMapProps) {
  const { options, view, source } = useMemo(() => heatMapView(data, settings, historyPilot), [data, settings]);
  const fallback = useMemo(() => heatMapView(data, undefined, historyPilot).view, [data]);
  const fields = fieldOptions.filter(({ key }) => key !== 'RS' || view.size === key || view.color === key
    || heatMapSymbols(data, source).some(ticker => Number.isFinite(data.watchMetrics?.[ticker]?.RS)));
  function update(patch: Partial<HeatMapView>) {
    onSettings({ view: { ...view, ...patch }, templates: settings?.templates });
  }

  return <div className="market-tools heat-map-toolbar">
    <div className="heat-map-controls">
      <BubbleChartPicker label="Universe" marker={<svg viewBox="0 0 16 16"><path d="M2.5 3.5h11v9h-11zm0 4h11m-5.5-4v9" /></svg>}
        value={view.source} options={options} groups={bubbleSourceGroups} onSelect={source => update({ source })} />
      <BubbleChartPicker label="Displayed Value" marker={<svg viewBox="0 0 16 16"><path d="m3 8 4-4 5 5-4 4zM6 4 5 2m4 8H5m8 0 1.5 2" /></svg>}
        value={view.color} options={fields} onSelect={color => { if (isHeatField(color)) update({ color }); }} />
      <BubbleChartPicker label="Box Sizing" marker={<svg viewBox="0 0 16 16"><path d="M3 6V3h3m4 0h3v3m0 4v3h-3m-4 0H3v-3" /></svg>}
        value={view.size} options={fields} onSelect={size => { if (isHeatField(size)) update({ size }); }} />
    </div>
    <ChartTemplates label="Heat Map" settings={settings} fallback={fallback} onSettings={onSettings} />
  </div>;
}

export function HeatMap({ data, settings, selected, selectSymbol, failed }: Omit<HeatMapProps, 'onSettings'> & {
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  failed: boolean;
}) {
  const { source, view } = useMemo(() => heatMapView(data, settings, historyPilot), [data, settings]);
  const groups = useMemo(() => {
    const symbols = heatMapSymbols(data, source);
    const priced = source?.kind === 'overview' ? symbols.filter(symbol => Number.isFinite(data.watchMetrics?.[symbol]?.PRICE)) : symbols;
    const values = view.color === 'RS_12M' || view.size === 'RS_12M' ? chartMetrics(data, priced) : data.watchMetrics;
    return heatGroups(priced, values, data.companies, view);
  }, [source, data, view]);

  return <section className="heat-map" aria-label="Heat Map">
    {groups.length ? <HeatMapPlot key={view.source} groups={groups} color={view.color} size={view.size}
      selected={selected} selectSymbol={selectSymbol} />
      : <p className="grid-panel-placeholder" role="status">{source?.kind === 'overview'
        ? failed ? 'Daily prices unavailable.' : 'Loading daily prices…'
        : 'No assets match this universe. Choose another watchlist or add tickers.'}</p>}
  </section>;
}

const boxStyle = ({ x, y, width, height }: HeatRect) => ({ left: x, top: y, width, height });
const inner = (rect: HeatRect, top: number): HeatRect => ({
  x: 1, y: top + 1, width: Math.max(0, rect.width - 2), height: Math.max(0, rect.height - top - 2),
});

function HeatMapPlot({ groups, color, size, selected, selectSymbol }: {
  groups: HeatSector[];
  color: HeatField;
  size: HeatField;
  selected: string | null;
  selectSymbol: (ticker: string) => void;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [focus, setFocus] = useState<{ sector: string; industry?: string }>();
  useEffect(() => {
    const element = plot.current;
    const Observer = element?.ownerDocument.defaultView?.ResizeObserver;
    if (!element || !Observer) return;
    const observer = new Observer(([entry]) => {
      const { width, height } = entry.contentRect;
      setDimensions({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const sector = groups.find(group => group.name === focus?.sector);
  const industry = sector?.industries.find(group => group.name === focus?.industry);
  const area = { x: 0, y: 0, ...dimensions };
  const magnitude = useMemo(() => {
    let max = 0;
    for (const sector of groups) for (const industry of sector.industries) {
      for (const tile of industry.tiles) max = Math.max(max, Math.abs(tile.value ?? 0));
    }
    return max || 1;
  }, [groups]);

  function industryTiles(group: HeatIndustry, area: HeatRect) {
    return heatLayout(group.tiles, area).map(({ item, rect }) => {
      const { symbol, value } = item;
      const reading = format(color, value);
      const sizing = format(size, item.size);
      const tone = value === undefined || Math.abs(value) / magnitude < 0.015 ? 'neutral' : value < 0 ? 'down' : 'up';
      const strength = tone === 'neutral' ? 0 : 24 + 72 * Math.sqrt(Math.abs(value ?? 0) / magnitude);
      const label = symbol + ' · ' + HEAT_FIELDS[color] + ': ' + reading + ' · ' + HEAT_FIELDS[size] + ': ' + sizing;
      const showReading = rect.width >= 40 && rect.height >= 33;
      const fontSize = Math.min(24, (rect.width - 4) / Math.max(2.5, symbol.length * .65),
        (rect.height - 4) / (showReading ? 3.15 : 1.35));
      const showSymbol = fontSize >= 8;
      return <button type="button" className="heat-map-tile" key={symbol} title={label} aria-label={label}
        aria-pressed={selected === symbol} data-tone={tone}
        style={{ ...boxStyle(rect), fontSize, backgroundColor: 'color-mix(in srgb, var(--heat-tone) ' + strength + '%, var(--heat-neutral))' }}
        onClick={() => selectSymbol(symbol)}>
        {showSymbol && <strong>{symbol}</strong>}
        {showReading && <span>{reading}</span>}
      </button>;
    });
  }

  function industries(group: HeatSector, area: HeatRect) {
    return heatLayout(group.industries, area).map(({ item, rect }) => {
      const titleHeight = rect.width >= 46 && rect.height >= 40 ? 14 : 0;
      return <div key={item.name} className="heat-map-region heat-map-industry" style={boxStyle(rect)}>
        {!!titleHeight && <button type="button" className="heat-map-region-label" title={item.name}
          onClick={() => setFocus({ sector: group.name, industry: item.name })}>{item.name}</button>}
        {industryTiles(item, inner(rect, titleHeight))}
      </div>;
    });
  }

  return <>
    {sector && <nav className="heat-map-path" aria-label="Heat Map group">
      <button type="button" className="market-compact-button" aria-label="Back" onClick={() => setFocus(industry ? { sector: sector.name } : undefined)}>‹</button>
      <button type="button" onClick={() => setFocus(undefined)}>All</button><span aria-hidden="true">›</span>
      {industry ? <><button type="button" onClick={() => setFocus({ sector: sector.name })}>{sector.name}</button>
        <span aria-hidden="true">›</span><span aria-current="page">{industry.name}</span></>
        : <span aria-current="page">{sector.name}</span>}
    </nav>}
    <div className="heat-map-plot" ref={plot}>
      {industry ? industryTiles(industry, area) : sector ? industries(sector, area) :
        heatLayout(groups, area).map(({ item, rect }) => {
          const titleHeight = rect.width >= 40 && rect.height >= 28 ? 16 : 0;
          return <div className="heat-map-region heat-map-sector" key={item.name} style={boxStyle(rect)}>
            {!!titleHeight && <button type="button" className="heat-map-region-label" title={item.name}
              onClick={() => setFocus({ sector: item.name })}>{item.name}</button>}
            {industries(item, inner(rect, titleHeight))}
          </div>;
        })}
    </div>
  </>;
}
