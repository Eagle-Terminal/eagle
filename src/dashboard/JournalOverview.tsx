import type { JournalTrade } from './journalTrades.ts';
import { journalSummary } from './journalAnalytics.ts';
import { JournalChart } from './JournalChart.tsx';
import { journalDateLabel } from './journalLibrary.ts';

export const journalOverviewKinds = ['journal-exposure', 'journal-open-risk', 'journal-recent-trades', 'journal-performance', 'journal-pnl-curve'] as const;
export type JournalOverviewKind = typeof journalOverviewKinds[number];
export function isJournalOverview(kind: string): kind is JournalOverviewKind {
  return journalOverviewKinds.some(item => item === kind);
}

export const journalCurrency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const pnlTone = (value: number | undefined) => value === undefined || value === 0 ? undefined : value > 0 ? 'up' : 'down';
export const tradeMoney = (value?: number) => value === undefined ? '—' : journalCurrency.format(value);
const number = (value?: number, suffix = '') => value === undefined ? '—' : rate.format(value) + suffix;

function Metric({ label, value, tone, detail }: { label: string; value: string; tone?: 'up' | 'down'; detail?: string }) {
  return <div><dt>{label}</dt><dd data-tone={tone}>{value}</dd>{detail && <small>{detail}</small>}</div>;
}

export function JournalOverview({ kind, summary }: { kind: JournalOverviewKind; summary: ReturnType<typeof journalSummary> }) {
  const { open, closed, total, longExposure, shortExposure, risk, tracked, winRate, profitFactor, expectancy, averageR, curve } = summary;
  if (kind === 'journal-performance') return <dl className="journal-stats">
    <Metric label="Net realized P/L" value={closed.length ? tradeMoney(total) : '—'} tone={pnlTone(total)} />
    <Metric label="Win rate" value={number(winRate, '%')} detail={closed.length ? summary.wins + ' of ' + closed.length : undefined} />
    <Metric label="Profit factor" value={number(profitFactor)} />
    <Metric label="Average trade" value={tradeMoney(expectancy)} tone={pnlTone(expectancy)} />
    <Metric label="Average R" value={number(averageR, 'R')} tone={pnlTone(averageR)} />
    <Metric label="Closed trades" value={String(closed.length)} />
  </dl>;
  if (kind === 'journal-open-risk') return <dl className="journal-stats">
    <Metric label="Risk to initial stops" value={tracked ? tradeMoney(risk) : '—'} detail={tracked + ' of ' + open.length + ' with stops'} />
    <Metric label="Long cost basis" value={tradeMoney(longExposure)} />
    <Metric label="Short cost basis" value={tradeMoney(shortExposure)} />
  </dl>;
  if (kind === 'journal-pnl-curve') return <section className="journal-curve">
    <div><small>Cumulative realized P/L</small><strong data-tone={pnlTone(total)}>{closed.length ? tradeMoney(total) : '—'}</strong></div>
    <JournalChart points={curve} zero label="Cumulative realized profit or loss by close date"
      empty="Closed trades will appear here." />
  </section>;
  if (kind === 'journal-exposure') return <div className="journal-table-scroll"><table className="journal-table" aria-label="Open journal positions">
    <thead><tr>{['Symbol', 'Side', 'Shares', 'Entry', 'Stop'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{open.map((trade: JournalTrade) => <tr key={trade.id}><th scope="row">{trade.ticker}</th>
      <td>{trade.side === 'long' ? 'Long' : 'Short'}</td><td>{number(trade.shares)}</td>
      <td>{tradeMoney(trade.entryPrice)}</td><td>{tradeMoney(trade.stop)}</td></tr>)}
      {!open.length && <tr><td className="journal-empty" colSpan={5}>No open trades.</td></tr>}</tbody>
  </table></div>;
  return <div className="journal-table-scroll"><table className="journal-table" aria-label="Recent closed trades">
    <thead><tr>{['Symbol', 'Closed', 'Net P/L', 'R'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{closed.slice(-10).reverse().map(({ trade, date, pnl, multiple }) => <tr key={trade.id}>
      <th scope="row">{trade.ticker}</th><td>{journalDateLabel(date)}</td><td data-tone={pnlTone(pnl)}>{tradeMoney(pnl)}</td>
      <td data-tone={pnlTone(multiple)}>{number(multiple, 'R')}</td></tr>)}
      {!closed.length && <tr><td className="journal-empty" colSpan={4}>No closed trades.</td></tr>}</tbody>
  </table></div>;
}
