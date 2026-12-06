import { useMemo, useState } from 'react';
import { ActionMenu, SettingsIcon } from '../ActionMenu.tsx';
import type { CompanyData } from './marketData.ts';
import type { DailyMarketHistory } from './newHighsLows.ts';
import { stageDisplays, stageDistribution, stageLevels, stageMembers, stageRows, stages, stageShare } from './stageAnalysis.ts';
import type { Stage, StageAnalysisSettings, StageLevel, StageRow, StageSort } from './stageAnalysis.ts';

type SettingsProps = { settings: StageAnalysisSettings; onSettings: (settings: StageAnalysisSettings) => void };
type Drill = { name: string; stage?: Stage };

export function StageAnalysisControls({ settings, onSettings }: SettingsProps) {
  const [menu, setMenu] = useState<{ kind: 'classification' | 'display'; anchor: HTMLButtonElement }>();

  function toggleMenu(kind: 'classification' | 'display', anchor: HTMLButtonElement) {
    setMenu(menu?.kind === kind ? undefined : { kind, anchor });
  }

  function toggleStage(stage: Stage) {
    const selected = settings.visible.includes(stage);
    const visible = stages.filter(item => item === stage ? !selected : settings.visible.includes(item));
    const { sort } = settings;
    if (!visible.length) return;
    onSettings({ ...settings, visible, sort: sort.key === stage && selected ? { key: visible[0], order: 'desc' } : sort });
  }

  return <div className="stage-analysis-controls">
    <button type="button" className="market-compact-button stage-analysis-level" aria-label="Classification"
      aria-haspopup="menu" aria-expanded={menu?.kind === 'classification'}
      onClick={event => toggleMenu('classification', event.currentTarget)}>
      <span>{stageLevels[settings.level]}</span><span aria-hidden="true">▾</span>
    </button>
    <button type="button" className="market-compact-button stage-analysis-settings" aria-label="Stage display options"
      title="Stage display options" aria-haspopup="menu" aria-expanded={menu?.kind === 'display'}
      onClick={event => toggleMenu('display', event.currentTarget)}><SettingsIcon /></button>
    {menu?.kind === 'classification' && <ActionMenu anchor={menu.anchor} alignEnd label="Classification options" onClose={() => setMenu(undefined)}>
      {(Object.keys(stageLevels) as StageLevel[]).map(level => <button key={level} type="button" role="menuitemradio"
        tabIndex={-1} aria-checked={settings.level === level} onClick={() => {
          onSettings({ ...settings, level });
          setMenu(undefined);
        }}>{stageLevels[level]}</button>)}
    </ActionMenu>}
    {menu?.kind === 'display' && <ActionMenu anchor={menu.anchor} alignEnd label="Stage Analysis settings" onClose={() => setMenu(undefined)}>
      <div className="panel-size-group" role="group" aria-label="Stages">
        <span>Stages</span>
        {stages.map(stage => <button key={stage} type="button" role="menuitemcheckbox" tabIndex={-1}
          disabled={settings.visible.length === 1 && settings.visible[0] === stage}
          aria-checked={settings.visible.includes(stage)} onClick={() => toggleStage(stage)}>S{stage}</button>)}
      </div>
      <div className="panel-size-group" role="group" aria-label="Display">
        <span>Display</span>
        {(Object.keys(stageDisplays) as StageAnalysisSettings['display'][]).map(display => <button key={display} type="button"
          role="menuitemradio" tabIndex={-1} aria-checked={settings.display === display}
          onClick={() => { onSettings({ ...settings, display }); setMenu(undefined); }}>{stageDisplays[display]}</button>)}
      </div>
    </ActionMenu>}
  </div>;
}

function StageDistribution({ row, visible }: { row: StageRow; visible: Stage[] }) {
  return <div className="stage-analysis-distribution" aria-hidden="true">
    {stages.map(stage => <span key={stage} data-stage={stage} data-hidden={!visible.includes(stage)}
      style={{ width: stageShare(row, stage) * 100 + '%' }} />)}
  </div>;
}

const percentage = (row: StageRow, stage: Stage) => Math.round(stageShare(row, stage) * 100) + '%';
const changeFormat = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function StageAnalysis({ bars, companies, selected, selectSymbol, settings, onSettings }: SettingsProps & {
  bars: DailyMarketHistory;
  companies: Record<string, CompanyData>;
  selected: string | null;
  selectSymbol: (ticker: string) => void;
}) {
  const [drill, setDrill] = useState<Drill>();
  const members = useMemo(() => stageMembers(bars), [bars]);
  const { visible, level, display, sort } = settings;
  const market = useMemo(() => stageDistribution('Market Overview', members), [members]);
  const rows = stageRows(members, companies, level).sort((a, b) => {
    const order = sort.order === 'asc' ? 1 : -1;
    if (sort.key === 'name') return order * a.name.localeCompare(b.name);
    const difference = display === 'count' ? a.counts[sort.key] - b.counts[sort.key] :
      stageShare(a, sort.key) - stageShare(b, sort.key);
    return order * difference || a.name.localeCompare(b.name);
  });
  const opened = rows.find(row => row.name === drill?.name);

  function sortBy(key: StageSort['key']) {
    const order = sort.key === key ? (sort.order === 'asc' ? 'desc' : 'asc') : key === 'name' ? 'asc' : 'desc';
    onSettings({ ...settings, sort: { key, order } });
  }

  function sortIndicator(key: StageSort['key']) {
    return sort.key === key ? sort.order === 'asc' ? 'ascending' : 'descending' : 'none';
  }

  if (drill && opened) {
    return <StageConstituents row={opened} stage={drill.stage} selected={selected}
      selectSymbol={selectSymbol} onBack={() => setDrill(undefined)} />;
  }

  const stageColumnWidth = display === 'both' ? 56 : 36;
  return <div className="stage-analysis">
    <section className="stage-analysis-overview" aria-label="Market Overview">
      <strong>Market Overview</strong>
      <StageDistribution row={market} visible={visible} />
      <div className="stage-analysis-legend">
        {visible.map(stage => <div key={stage} data-stage={stage}>
          <strong>S{stage}</strong><span>{market.counts[stage]} · {percentage(market, stage)}</span>
        </div>)}
      </div>
    </section>
    <div className="stage-analysis-table-scroll">
      <table className="stage-analysis-table" data-display={display} aria-label="Stage distribution by classification"
        style={{ minWidth: 210 + visible.length * stageColumnWidth }}>
        <colgroup>
          <col />
          <col className="stage-distribution-column" />
          {visible.map(stage => <col key={stage} style={{ width: stageColumnWidth }} />)}
          <col className="stage-health-column" />
        </colgroup>
        <thead><tr>
          <th scope="col" aria-sort={sortIndicator('name')}>
            <button type="button" onClick={() => sortBy('name')}>{stageLevels[level]}</button>
          </th>
          <th scope="col">Distribution</th>
          {visible.map(stage => <th key={stage} scope="col" data-stage={stage} aria-sort={sortIndicator(stage)}>
            <button type="button" aria-label={'Sort by Stage ' + stage} onClick={() => sortBy(stage)}>S{stage}</button>
          </th>)}
          <th scope="col">Health</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.name}>
          <th scope="row">
            <button type="button" title={row.name} onClick={() => setDrill({ name: row.name })}>
              <span>{row.name}</span><small>({row.members.length})</small>
            </button>
          </th>
          <td><StageDistribution row={row} visible={visible} /></td>
          {visible.map(stage => <td key={stage} data-stage={stage}>
            <button type="button" aria-label={row.name + ', Stage ' + stage} disabled={row.counts[stage] === 0}
              onClick={() => setDrill({ name: row.name, stage })}>
              {display === 'count' ? row.counts[stage] : display === 'percent' ? percentage(row, stage) :
                row.counts[stage] + ' · ' + percentage(row, stage)}
            </button>
          </td>)}
          <td title="Health data unavailable">—</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p className="empty-list">No stocks available.</p>}
  </div>;
}

function StageConstituents({ row, stage, selected, selectSymbol, onBack }: {
  row: StageRow;
  stage?: Stage;
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  onBack: () => void;
}) {
  const members = row.members.filter(item => stage === undefined || item.stage === stage)
    .sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity) || a.symbol.localeCompare(b.symbol));
  const extent = Math.max(.01, ...members.map(item => Math.abs(item.change ?? 0)));
  return <section className="stage-analysis stage-constituents" aria-label="Stage constituents">
    <div className="market-tools stage-constituents-title" data-stage={stage}>
      <button type="button" className="market-compact-button" aria-label="Back" onClick={onBack}>‹</button>
      <strong>{stage === undefined ? row.name : `Stage ${stage} stocks in ${row.name}`}</strong>
    </div>
    <div className="stage-constituents-labels">
      <span>{members.length} stocks</span><span>Change vs. previous close</span>
    </div>
    <div className="stage-constituents-rows">
      {members.map(item => {
        const change = item.change ?? 0;
        const direction = change < 0 ? 'down' : 'up';
        return <button key={item.symbol} type="button" className="stage-constituent" aria-label={item.symbol}
          aria-pressed={selected === item.symbol} onClick={() => selectSymbol(item.symbol)}>
          <span>{item.symbol}</span>
          <span className="stage-constituent-meter" aria-hidden="true"><span data-trend={direction}
            style={{ width: 50 * Math.abs(change) / extent + '%' }} /></span>
          <span className="stage-constituent-change" data-trend={direction}>{item.change === undefined ? '—' : changeFormat.format(change) + '%'}</span>
        </button>;
      })}
    </div>
  </section>;
}
