import { calendarUTC, shiftCalendarDays } from './calendarDates.ts';
import { journalPrices } from './journalLibrary.ts';
import type { JournalNotebook, JournalSnapshot, ModelBook } from './journalLibrary.ts';
import type { JournalTrade } from './journalTrades.ts';
import type { MarketHistory, PriceBar } from './marketHistory.ts';

const symbols = ['ORBX', 'NRTX', 'DEMO-A', 'DEMO-B'] as const;
const setups = ['Base Breakout', 'Higher Low', 'Double Top', 'IPO Base'] as const;
const closedCount = 22;
const money = (value: number) => Number(value.toFixed(2));

function lastSession(date: string) {
  const day = calendarUTC(date).getUTCDay();
  return shiftCalendarDays(date, day === 0 ? -2 : day === 6 ? -1 : 0);
}

function demoHistory(lastDate: string): MarketHistory {
  const priceBars = Object.fromEntries(symbols.map((ticker, symbolIndex) => {
    const daily: PriceBar[] = [];
    const base = 41 + symbolIndex * 17;
    for (let offset = -88; offset <= 0; offset++) {
      const session = shiftCalendarDays(lastDate, offset);
      if (lastSession(session) !== session) continue;
      const i = daily.length, phase = symbolIndex * 1.7;
      const close = money(base + i * (0.25 - symbolIndex * .09) + 4.8 * Math.sin(i / 4.8 + phase) +
        1.5 * Math.sin(i * 1.1 + phase));
      const open = money((daily.at(-1)?.close ?? close) + .43 * Math.sin(i * 1.8 + phase));
      daily.push({ time: calendarUTC(session).getTime(), session, close, open,
        high: money(Math.max(open, close) + .65 + (i % 5) * .17),
        low: money(Math.min(open, close) - .56 - (i % 4) * .19) });
    }
    return [ticker, { daily }];
  }));
  return { priceBars };
}

export function journalDemoTrades(today: string, history = demoHistory(lastSession(today))): JournalTrade[] {
  const lastDate = lastSession(today);
  return Array.from({ length: closedCount + 4 }, (_, index) => {
    const slot = index % symbols.length;
    const ticker = symbols[slot];
    const side = index % 4 === 2 || index % 7 === 0 ? 'short' : 'long';
    const direction = side === 'long' ? 1 : -1;
    const daily = history.priceBars![ticker].daily!;
    const offset = index < closedCount ? (index - closedCount + 1) * 3 - 4 : (index - closedCount - 3) * 3;
    const entryDate = lastSession(shiftCalendarDays(lastDate, offset));
    const end = lastSession(shiftCalendarDays(entryDate, 5 + index % 5));
    const exitDate = end > lastDate ? lastDate : end;
    const entryPrice = daily.find(bar => bar.session === entryDate)!.open!;
    const exitPrice = daily.find(bar => bar.session === exitDate)!.close;
    return {
      id: 'demo-journal-' + index, ticker, side, shares: 12 + index * 3,
      entryDate, entryPrice, stop: index % 6 === 0 ? undefined : money(entryPrice - direction * (1.4 + index % 4)), fees: 1.5,
      ...(index < closedCount ? { exit: { date: exitDate, price: exitPrice } } : {}),
      ...(index % 3 !== 2 ? { review: {
        before: ['Wait for a close outside the range.', 'Keep risk below the pullback low.', 'Watch the failed retest.', 'Allow the range to settle.'][slot],
        after: index % 3 === 0 ? 'The first move worked. Review whether the exit left room for a retest.' : 'Wait for confirmation on the next entry.',
        playbook: setups[slot], emotion: index % 4 === 0 ? 'Patient' : 'Focused',
        tags: [setups[slot], index % 3 === 1 ? 'Retest' : 'Confirmation'], reviewed: index % 2 === 0 && index < closedCount,
      } } : {}),
    };
  });
}

export function buildJournalDemo(today: string) {
  const history = demoHistory(lastSession(today));
  const trades = journalDemoTrades(today, history);
  function snapshot(ticker: string, until = today): JournalSnapshot {
    return { ticker, capturedOn: until, demo: true, prices: journalPrices(history, ticker).filter(point => point.date <= until).slice(-38) };
  }

  const notebook: JournalNotebook = {
    folders: [
      { id: 'demo-market-plans', name: 'Market Plans' },
      { id: 'demo-trade-reviews', name: 'Trade Reviews' },
      { id: 'demo-weekly', name: 'Weekly Reviews' },
    ],
    entries: {
      'demo-premarket': { title: 'Premarket Plan', text: 'Plan\n• Focus on the cleanest breakout and one retest.\n• Write down the invalidation before entering.\n\nWatch\nORBX — wait for a close above the prior range.\nNRTX — check whether the pullback holds.', folderId: 'demo-market-plans', favorite: true, tags: ['Premarket', 'Risk'], updatedOn: today, snapshot: snapshot('ORBX') },
      'demo-recap': { title: 'Weekly Review', text: 'What worked\n• Waited for confirmation on the strongest setups.\n\nNext week\n• Record the reason for every early exit.', folderId: 'demo-weekly', favorite: true, tags: ['Weekly'], updatedOn: shiftCalendarDays(today, -3) },
      'demo-review': { title: 'NRTX Retest Review', text: 'Entry\nWaited for the second test of support.\n\nLesson\nCompare the first touch with the confirmed retest before adjusting position size.', folderId: 'demo-trade-reviews', tags: ['Retest'], updatedOn: shiftCalendarDays(today, -5), snapshot: snapshot('NRTX') },
      'demo-checklist': { title: 'Trade Checklist', text: '• Identify the setup and invalidation.\n• Check planned size and risk.\n• Set the stop before submitting.\n• Write down the exit plan.', template: true, tags: ['Process'], updatedOn: shiftCalendarDays(today, -8) },
      'demo-posttrade': { title: 'Post-trade Review', text: 'Setup\n\nEntry & Exit\n\nWhat went well?\n\nWhat would I change?', template: true, tags: ['Review'], updatedOn: shiftCalendarDays(today, -12) },
    },
  };
  const reviewedCharts = trades.filter(trade => !!trade.exit && !!trade.review).slice(-6);
  const books: ModelBook[] = [
    { id: 'demo-book-setups', title: 'Setup Studies', description: 'Breakouts, failed retests and continuation examples from the demo journal.',
      examples: reviewedCharts.slice(-3).reverse().map(trade => ({
        id: 'example-' + trade.id, title: trade.ticker + ' · ' + trade.review!.playbook, notes: trade.review!.before,
        tags: trade.review!.tags, snapshot: snapshot(trade.ticker, trade.exit!.date),
      })) },
    { id: 'demo-book-reviews', title: 'Recent Reviews', description: 'Examples saved alongside the trade reviews.',
      examples: reviewedCharts.slice(0, 3).reverse().map(trade => ({
        id: 'example-' + trade.id, title: trade.ticker + ' · ' + trade.review!.playbook, notes: trade.review!.after,
        tags: trade.review!.tags, snapshot: snapshot(trade.ticker, trade.exit!.date),
      })) },
  ];
  return { history, trades, notebook, books };
}
