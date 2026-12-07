import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultTopMovers, easternMoverDate, moverCalendarMonth, moverDates, topMoverRows, validTopMoverDays } from './topMovers.ts';
import type { TopMoverDay } from './topMovers.ts';

const day: TopMoverDay = {
  date: '2026-03-20',
  sessions: {
    Pre: [{ symbol: 'AAA', price: 105, referenceClose: 100 }],
    Regular: [{ symbol: 'AAA', price: 90, referenceClose: 100 }, { symbol: 'BBB', price: 100, referenceClose: 100 }],
    Post: [{ symbol: 'AAA', price: 99, referenceClose: 90, catalyst: 'Supplied by provider' }],
  },
};

test('uses each session reference close and preserves distinct moves of the same symbol in All', () => {
  const rows = topMoverRows(day, defaultTopMovers);
  assert.deepEqual(rows.map(row => [row.session, row.change]), [['Post', 10], ['Pre', 5], ['Regular', -10]]);
  assert.equal(rows[0].catalyst, 'Supplied by provider');
  assert.equal(rows[1].catalyst, undefined);
  assert.deepEqual(topMoverRows(day, { ...defaultTopMovers, session: 'Regular' }).map(row => row.symbol), ['AAA']);
});

test('brings bearish movers up in sentiment mode and honors ascending percent order', () => {
  assert.deepEqual(topMoverRows(day, { ...defaultTopMovers, sort: 'sentiment' }).map(row => row.session),
    ['Regular', 'Post', 'Pre']);
  assert.deepEqual(topMoverRows(day, { ...defaultTopMovers, sort: 'change-asc' }).map(row => row.session), ['Regular', 'Pre', 'Post']);
});

test('steps over nontrading dates and refuses future dates and duplicate symbols in one session', () => {
  assert.equal(easternMoverDate(new Date('2026-03-20T01:00Z')), '2026-03-19');
  assert.deepEqual(moverDates(['2026-03-20', '2026-03-23', '2026-03-24'], '2026-03-23', '2026-03-22'),
    { date: '2026-03-22', previous: '2026-03-20', next: '2026-03-23' });
  assert.equal(moverDates(['2026-03-20', '2026-03-24'], '2026-03-23', '2026-03-25').date, '2026-03-20');
  assert.equal(validTopMoverDays([day]), true);
  assert.equal(validTopMoverDays([{ ...day, sessions: { Pre: [...day.sessions.Pre!, ...day.sessions.Pre!] } }]), false);
});


test('builds a full month grid with leap day and adjacent months', () => {
  const days = moverCalendarMonth('2028-02-20');
  assert.equal(days.length, 42);
  assert.equal(days[0], '2028-01-30');
  assert.ok(days.includes('2028-02-29'));
  assert.equal(days.at(-1), '2028-03-11');
});
