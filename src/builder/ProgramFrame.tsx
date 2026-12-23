import { cloneElement, useCallback, useContext, useEffect, useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { accountLocal } from '../accountStorage.ts';
import type { PanelHeader } from '../dashboard/PanelHeader.tsx';
import { PanelSettings, type PanelSetting } from '../dashboard/PanelSettings.ts';
import { usePanelConnection } from '../dashboard/panelConnections.ts';
import { ProgramPanel } from './program/ProgramPanel.tsx';
import { PanelTopbar } from './program/ProgramTopbar.tsx';
import { ChartDefaultsProvider, ChartInstance } from './program/ChartPreferences.tsx';
import { readPanelCharts, type ChartPreferences } from './program/chartOptions.ts';
import { controlValues, panelConfig, type ControlValues } from './program/panelConfig.ts';
import { weeklyMode } from './program/universe.ts';
import { SymbolOptions } from './SymbolOptions.tsx';
import { PreviewMarket } from './previewMarket.ts';
import { periods, panelChoices, panelData, emptyPanelData, useBuilderHistory } from './panelData.ts';
import type { RuntimeStatus } from './usePine.ts';
import './program-frame.css';
import './program/chartSettings.css';

export type FrameHeader = ReactElement<ComponentProps<typeof PanelHeader>>;
export type FrameProps = { code: string; header: FrameHeader; report?: (status: RuntimeStatus) => void; dashboard?: string };

export function panelMenus(settings: readonly PanelSetting[], preview: boolean) {
  const menuActions: PanelSetting[] = [];
  const chartSettings: PanelSetting[] = [];
  const chartPrefix = 'chart:';
  const titles = new Map<string, number>();
  for (const item of settings) {
    if (!item.action && item.id.startsWith(chartPrefix)) titles.set(item.label, (titles.get(item.label) ?? 0) + 1);
  }
  for (const entry of settings) {
    const item = !entry.action && entry.id.startsWith(chartPrefix) && (titles.get(entry.label) ?? 0) > 1
      ? { ...entry, label: entry.label + ' · ' + entry.id.slice(chartPrefix.length) } : entry;
    if (item.action) menuActions.push(item);
    else if (preview && item.id.startsWith(chartPrefix)) chartSettings.push(item);
    else menuActions.push({ ...item, label: 'Settings · ' + item.label });
  }
  return { menuActions, chartSettings };
}

export default function ProgramFrame({ header, code, report, dashboard, legacyPanelId, children }: FrameProps & {
  children?: React.ReactNode;
  legacyPanelId?: string;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const preferencesKey = 'eagle.builder.charts.' + dashboard;
  const [values, setValues] = useState(() => {
    try {
      const saved = dashboard && (accountLocal.getItem(preferencesKey) ??
        (legacyPanelId ? accountLocal.getItem('eagle.builder.charts.' + legacyPanelId) : null));
      return readPanelCharts(saved ? JSON.parse(saved) : {});
    }
    catch { return {}; }
  });
  function save(id: string, preferences: ChartPreferences) {
    const next = { ...values, [id]: preferences };
    accountLocal.setItem(preferencesKey, JSON.stringify(next));
    setValues(next);
  }
  const slot = useMemo(() => ({ target }), [target]);
  const [settings, setSettings] = useState<PanelSetting[]>([]);
  const register = useCallback((item: PanelSetting) => {
    setSettings(previous => [...previous, item]);
    return () => setSettings(previous => previous.filter(other => other !== item));
  }, []);
  const config = useMemo(() => panelConfig(code), [code]);
  const [selection, select] = useState<ControlValues>({});
  const preview = useContext(PreviewMarket);
  const connection = usePanelConnection(panelChoices, preview?.symbol ?? undefined);
  const { symbol, period } = connection.select;
  // Intraday reads of the selected symbol must see the chart's forming bar
  // whether or not the script also refers to the bars prop.
  const needsHistory = config.needsChart || weeklyMode(code) || (period !== 'D' && !!symbol && config.readsSelection);
  const history = useBuilderHistory(symbol, period, needsHistory && !config.errors.length, true);
  const { data, error } = useMemo(() => {
    if (!needsHistory) return { data: emptyPanelData(symbol, period) };
    if (!history.market) return {};
    try { return { data: panelData(history.market, period, code) }; }
    catch (e) { return { error: e instanceof Error ? e.message : 'History unavailable.' }; }
  }, [symbol, period, code, needsHistory, history.market]);
  useEffect(() => {
    if (!data) report?.({ pending: !!history.loading, error });
  }, [data, report, history.loading, error]);
  const controls = useMemo(() => controlValues(config, selection, symbol, period), [config, selection, symbol, period]);
  const filters = config.controls.length ? <div className="eb-controls">
    {config.controls.map(key => <select key={key} aria-label={key} value={controls[key]}
      disabled={key === 'interval' && !config.options.interval && connection.unavailable}
      onChange={event => {
        const value = event.target.value;
        // Author-defined options are parameters, never a request to change the market feed.
        if (config.options[key] || key === 'expiration') select({ ...selection, [key]: value });
        else connection.apply([{ type: 'chart', selection: key === 'symbol'
          ? { symbol: value, period } : { symbol, period: value } }]);
      }}>
      {key === 'symbol' && !config.options.symbol && !symbol && <option value="" disabled>Choose symbol</option>}
      {key === 'symbol' && !config.options.symbol ? <SymbolOptions/> : (config.options[key] ?? Object.keys(periods)).map(value =>
        <option key={value} value={value}>{key === 'interval' ? periods[value as keyof typeof periods] ?? value : value}</option>)}
    </select>)}
  </div> : null;
  return <PanelTopbar.Provider value={slot}><PanelSettings.Provider value={register}>
    {cloneElement(header, {
      ...panelMenus(settings, !dashboard),
      headerActions: <>{header.props.headerActions}<div ref={setTarget} className="sdk-topbar-slot"/></>,
    })}
    {config.errors.length ? <p role="alert">{config.errors[0].message}</p> :
      !data ? <div className="eb-controls">
        <span role="status">{error ?? history.message}</span>
        {history.error && <button onClick={history.retry}>Retry</button>}
        <select aria-label="Change linked symbol" value="" onChange={event => connection.apply([
          { type: 'chart', selection: { symbol: event.target.value, period: periods[period as keyof typeof periods] ? period : 'D' } },
        ])}>
          <option value="" disabled>Change linked symbol</option>
          <SymbolOptions/>
        </select>
      </div> :
      typeof Worker === 'undefined' ? <p role="status">Panel preview requires Web Workers.</p> :
      <ChartDefaultsProvider><ChartInstance.Provider value={dashboard ? { values, save } : null}>
        {(data.incomplete || (data.universe && history.market?.dailyIncomplete)) && <div className="eb-controls">
          <small role="status">Limited or unavailable history · {symbol}</small>
          <button type="button" onClick={history.retry}>Retry</button>
        </div>}
        <ProgramPanel {...data} link={connection.data} apply={connection.apply}
          native={config.native} controls={controls} filters={filters}
          accent="var(--eagle-accent)" code={code} report={report}>{children}</ProgramPanel>
      </ChartInstance.Provider></ChartDefaultsProvider>}
  </PanelSettings.Provider></PanelTopbar.Provider>;
}
