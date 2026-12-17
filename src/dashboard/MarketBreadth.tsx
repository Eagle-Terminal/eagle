import { useMemo } from 'react';
import { StageDistribution } from './StageAnalysis.tsx';
import { bullishShare, marketBreadthGauges, marketStageHistory } from './marketBreadth.ts';
import type { BreadthHistory } from './marketBreadth.ts';
import type { MarketClose } from './marketClose.ts';
import { stageDistribution, stageMembers, stageShare, stages } from './stageAnalysis.ts';

const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('en-US');
const STAGE_NAMES = { 1: 'Basing', 2: 'Advancing', 3: 'Topping', 4: 'Declining' };
const chartDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function StageHistoryChart({ points }: { points: ReturnType<typeof marketStageHistory> }) {
  if (!points.length) return null;
  const peak = points.reduce((highest, point) =>
    Math.max(highest, ...stages.map(stage => point.counts[stage] / point.total)), 0);
  const ceiling = Math.max(.25, Math.ceil(peak * 4) / 4);
  const ticks = [0, .5, 1];
  const dateIndices = [...new Set([0, Math.round((points.length - 1) / 2), points.length - 1])];
  const x = (index: number) => points.length === 1 ? 500 : 1000 * index / (points.length - 1);
  const y = (share: number) => 200 * (1 - share / ceiling);

  return <figure className="market-breadth-history" aria-label="Daily stage distribution">
    <figcaption className="market-breadth-chart-legend">
      {stages.map(stage => <span key={stage} data-stage={stage}>S{stage}</span>)}
    </figcaption>
    <svg viewBox="0 0 1000 200" preserveAspectRatio="none" role="img" aria-label="Daily percentages for S1, S2, S3 and S4">
      {ticks.map(tick => <line key={tick} x1={0} x2={1000} y1={y(tick * ceiling)} y2={y(tick * ceiling)} />)}
      {stages.map(stage => {
        const coordinates = points.map((point, index) => {
          const px = x(index);
          const py = y(point.counts[stage] / point.total);
          return [px, py] as const;
        });
        return coordinates.length === 1
          ? <circle key={stage} data-stage={stage} cx={coordinates[0][0]} cy={coordinates[0][1]} r={2} />
          : <polyline key={stage} data-stage={stage} points={coordinates.map(point => point.join(',')).join(' ')} />;
      })}
    </svg>
    <div className="market-breadth-y-axis" aria-hidden="true">
      {ticks.map(tick => <span key={tick} style={{ top: (1 - tick) * 100 + '%' }}>{percent.format(tick * ceiling)}</span>)}
    </div>
    <div className="market-breadth-x-axis" aria-hidden="true">
      {dateIndices.map(index => <span key={index} style={{ left: x(index) / 10 + '%' }}>
        {chartDate.format(new Date(points[index].date))}
      </span>)}
    </div>
  </figure>;
}

export function MarketBreadth({ bars, close }: { bars: BreadthHistory; close?: MarketClose }) {
  const gauges = useMemo(() => {
    const history = marketBreadthGauges(bars);
    if (!close) return history;
    const recent = marketBreadthGauges(close.bars);
    return [history[0], recent[1], recent[2], history[3], recent[4]];
  }, [bars, close]);
  const points = useMemo(() => marketStageHistory(bars), [bars]);
  const overview = useMemo(() => {
    const date = points.at(-1)?.date;
    const current = Object.fromEntries(Object.entries(bars).filter(([, history]) => history.at(-1)?.date === date));
    return stageDistribution('Market Overview', stageMembers(current));
  }, [points, bars]);

  return <div className="stage-analysis market-breadth">
    {close && <small className="panel-price-source">{close.source} · {close.universe} · {close.date} · {number.format(Object.keys(close.bars).length)} stocks and ETFs</small>}
    <div className="market-breadth-gauges">
      {gauges.map(gauge => {
        const share = bullishShare(gauge);
        const trend = share === undefined || share === .5 ? 'neutral' : share > .5 ? 'up' : 'down';
        return <section className="market-breadth-gauge" key={gauge.label} data-trend={trend} aria-label={gauge.label}>
          <div className="market-breadth-gauge-title">
            <strong title={gauge.label === 'Up on Volume vs Down on Volume' ? 'Above the previous 50 sessions’ average volume unless classified by the source' : undefined}>{gauge.label}</strong>
            <span>{share === undefined ? '—' : percent.format(share)}</span>
          </div>
          <div className="market-breadth-track" aria-hidden="true">
            <span style={{ width: (share ?? 0) * 100 + '%' }} />
          </div>
          <div className="market-breadth-counts">
            <span>{gauge.available ? number.format(gauge.up) : '—'} {gauge.upLabel}</span>
            <span>{gauge.available ? number.format(gauge.down) : '—'} {gauge.downLabel}</span>
          </div>
        </section>;
      })}
    </div>
    <section className="stage-analysis-overview market-breadth-stages" aria-label="Stage Analysis">
      <strong>Stage Analysis</strong>
      <StageDistribution row={overview} visible={stages} />
      <dl className="market-breadth-stage-cards">
        {stages.map(stage => <div key={stage} data-stage={stage}>
          <dt><strong>S{stage}</strong><span>{STAGE_NAMES[stage]}</span></dt>
          <dd><strong>{percent.format(stageShare(overview, stage))}</strong><span>{number.format(overview.counts[stage])}</span></dd>
        </div>)}
      </dl>
    </section>
    <StageHistoryChart points={points} />
  </div>;
}
