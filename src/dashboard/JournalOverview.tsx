import { useState } from 'react';
import { calendarUTC, easternCalendarDate } from './calendarDates.ts';
import { journalCalendar, journalMonth } from './journalView.ts';
import type { MarketHistory } from './marketHistory.ts';
import type { JournalTrade } from './journalTrades.ts';
import { journalSummary } from './journalAnalytics.ts';
import { JournalChart } from './JournalChart.tsx';
import { usePositionBars } from './useJournalPrices.ts';
import { journalDateLabel, journalPrices } from './journalLibrary.ts';

export const journalOverviewKinds = ['journal-exposure', 'journal-open-risk', 'journal-recent-trades', 'journal-performance', 'journal-pnl-curve', 'journal-calendar'] as const;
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

const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function TradingCalendar({ closed, initial }: { closed: ReturnType<typeof journalSummary>['closed']; initial: string }) {
  const [month, setMonth] = useState(initial);
  const { weeks, includeWeekend } = journalCalendar(month, closed);
  const days = includeWeekend ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  return <section className="journal-pnl-calendar" aria-label="Monthly profit and loss">
    <div className="journal-bar">
      <button type="button" aria-label="Previous month" onClick={() => setMonth(journalMonth(month, -1))}>‹</button>
      <strong>{monthName.format(calendarUTC(month))}</strong>
      <button type="button" aria-label="Next month" onClick={() => setMonth(journalMonth(month, 1))}>›</button>
    </div>
    <div className="journal-table-scroll"><table aria-label="Daily realized P/L">
      <thead><tr>{[...days, 'Week'].map(day => <th key={day} scope="col">{day}</th>)}</tr></thead>
      <tbody>{weeks.map(({ week, cells, pnl, count }) => <tr key={week}>
        {cells.map(cell => <td key={cell.date} data-tone={pnlTone(cell.pnl)}>
          {cell.inMonth && <><time dateTime={cell.date}>{Number(cell.date.slice(-2))}</time>
            {(cell.count ?? 0) > 0 && <strong title={tradeMoney(cell.pnl) + ' · ' + cell.count + ' trades'}>{tradeMoney(cell.pnl)}</strong>}</>}
        </td>)}
        <td className="journal-calendar-week" data-tone={count ? pnlTone(pnl) : undefined}>
          {count > 0 && <strong title={tradeMoney(pnl) + ' · ' + count + ' trades'}>{tradeMoney(pnl)}</strong>}
        </td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

export function JournalOverview({ kind, summary, endDate, history }: { kind: JournalOverviewKind; summary: ReturnType<typeof journalSummary>; endDate?: string; history?: MarketHistory }) {
  const { open, closed, total, longExposure, shortExposure, risk, tracked, winRate, profitFactor, expectancy, averageR, curve } = summary;
  const positions = usePositionBars(kind === 'journal-exposure' ? open.map(trade => trade.ticker) : []);
  if (kind === 'journal-calendar') {
    const initial = journalMonth(endDate ?? closed.at(-1)?.date ?? easternCalendarDate());
    return <TradingCalendar key={initial} closed={closed} initial={initial} />;
  }
  if (kind === 'journal-performance') return <dl className="journal-stats">
    <Metric label="Net realized P/L" value={closed.length ? tradeMoney(total) : '—'} tone={pnlTone(total)} />
    <Metric label="Win rate" value={number(winRate, '%')} detail={closed.length
      ? [summary.wins + 'W', closed.filter(row => row.pnl < 0).length + 'L', closed.filter(row => row.pnl === 0).length + 'BE'].join(' / ') : undefined} />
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
    <thead><tr>{['Symbol', 'Side', 'Shares', 'Entry', 'Last Close', 'Open P/L', 'Stop'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{open.map((trade: JournalTrade) => {
      const daily = [...positions[trade.ticker]?.daily ?? [], ...history?.priceBars?.[trade.ticker]?.daily ?? []];
      const close = journalPrices({ priceHistory: history?.priceHistory, priceBars: { [trade.ticker]: { daily } } }, trade.ticker).findLast(point => point.date >= trade.entryDate && (!endDate || point.date <= endDate));
      const profit = close === undefined ? undefined : (close.value - trade.entryPrice) * trade.shares * (trade.side === 'long' ? 1 : -1);
      return <tr key={trade.id}><th scope="row">{trade.ticker}</th>
        <td>{trade.side === 'long' ? 'Long' : 'Short'}</td><td>{number(trade.shares)}</td>
        <td>{tradeMoney(trade.entryPrice)}</td><td title={close?.date}>{tradeMoney(close?.value)}</td>
        <td data-tone={pnlTone(profit)} title="Unrealized P/L at last close, before fees">{tradeMoney(profit)}</td><td>{tradeMoney(trade.stop)}</td></tr>;
    })}
    {!open.length && <tr><td className="journal-empty" colSpan={7}>No open trades.</td></tr>}</tbody>
  </table></div>;
  const recent = closed.slice(-10);
  const latest = recent.slice(-5).reverse();
  const lastResult = Math.sign(recent.at(-1)?.pnl ?? 0);
  let streak = 0;
  for (let i = closed.length - 1; i >= 0 && Math.sign(closed[i].pnl) === lastResult; i--) streak++;
  return <section className="journal-recent-trades">
    {!!recent.length && <div className="journal-streak">
      <div><small>Current streak</small><strong>{streak} {lastResult > 0 ? 'Win' : lastResult < 0 ? 'Loss' : 'Breakeven'}{streak === 1 ? '' : lastResult < 0 ? 'es' : 's'}</strong></div>
      <div className="journal-streak-tape" role="group" aria-label="Last ten trade results in chronological order">
        {recent.map(({trade, pnl}) => <span key={trade.id} data-tone={pnlTone(pnl)} title={trade.ticker + ' · ' + tradeMoney(pnl)}>
          {pnl > 0 ? 'W' : pnl < 0 ? 'L' : 'BE'}
        </span>)}
      </div>
    </div>}
    <div className="journal-table-scroll"><table className="journal-table" aria-label="Recent closed trades">
      <thead><tr>{['Symbol', 'Closed', 'Net P/L', 'R'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{latest.map(({ trade, date, pnl, multiple }) => <tr key={trade.id}>
        <th scope="row">{trade.ticker}</th><td>{journalDateLabel(date)}</td><td data-tone={pnlTone(pnl)}>{tradeMoney(pnl)}</td>
        <td data-tone={pnlTone(multiple)}>{number(multiple, 'R')}</td></tr>)}
        {!recent.length && <tr><td className="journal-empty" colSpan={4}>No closed trades.</td></tr>}</tbody>
    </table></div>
  </section>;
}
