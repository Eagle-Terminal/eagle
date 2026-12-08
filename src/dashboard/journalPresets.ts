import { calendarUTC, shiftCalendarDays } from './calendarDates.ts';
import type { ChartMark } from './JournalChart.tsx';
import type { JournalSnapshot, ModelBook } from './journalLibrary.ts';

const examples = [
  { id: 'base-breakout', ticker: 'DEMO-BREAK', title: 'Base Breakout', example: 'Range contraction and follow-through',
    notes: 'The swings narrow near the top of the range. Price then clears the range and holds it on the next pullback.',
    closes: [42, 44, 43, 46, 47, 45, 44, 46, 45, 46, 45.6, 46.5, 46.2, 46.7, 46.3, 47, 48.8, 50.2, 48.6, 51.3, 52.1],
    marks: [[7, 'Base'], [16, 'Breakout'], [18, 'Retest']] as const },
  { id: 'double-top', ticker: 'DEMO-TOP', title: 'Double Top', example: 'Second peak and support break',
    notes: 'The second push stalls near the first peak. The next decline undercuts the pivot low between the peaks.',
    closes: [51, 53, 56, 61, 64, 63, 61, 58, 56, 57, 59, 61, 63, 63.5, 61, 59, 57, 54, 53, 55, 50, 49],
    marks: [[4, 'First peak'], [13, 'Second peak'], [17, 'Support break']] as const },
  { id: 'higher-low', ticker: 'DEMO-HIGH', title: 'Higher Low', example: 'Shallower pullback after a rally',
    notes: 'The second pullback stays above the previous swing low. Watch where price resumes its move upward.',
    closes: [25, 26, 29, 33, 32, 29, 27, 28, 31, 33, 36, 34, 33, 32, 34, 35, 38, 40, 39, 42, 43],
    marks: [[6, 'Swing low'], [13, 'Higher low'], [16, 'Continuation']] as const },
  { id: 'ipo-base', ticker: 'DEMO-IPO', title: 'IPO Base', example: 'First range after a listing',
    notes: 'Early trading is volatile before price forms a narrower range. The example marks the range ceiling and the first move through it.',
    closes: [32, 29, 36, 40, 37, 34, 35, 39, 38, 36, 37, 38, 36.5, 37, 38, 37.5, 39, 42, 44, 42.8, 46],
    marks: [[0, 'Listing'], [11, 'First base'], [17, 'Range break']] as const },
];
const firstSession = '2026-03-02';
const sessions: string[] = [];
for (let offset = 0; sessions.length < Math.max(...examples.map(example => example.closes.length)); offset++) {
  const date = shiftCalendarDays(firstSession, offset);
  if (calendarUTC(date).getUTCDay() % 6) sessions.push(date);
}

export const modelBookPresets: ModelBook[] = examples.map(sample => {
  const prices = sample.closes.map((value, index) => {
    const open = Number(((sample.closes[index - 1] ?? value) + .36 * Math.sin(index * 2.4)).toFixed(2));
    return { date: sessions[index], value, candle: {
      open, high: Math.max(value, open) + .38 + (index % 4) * .17,
      low: Math.min(value, open) - .32 - (index % 3) * .2,
    } };
  });
  const snapshot: JournalSnapshot = { ticker: sample.ticker, capturedOn: prices[prices.length - 1].date, demo: true, prices };
  return {
    id: 'preset-' + sample.id, title: sample.title, description: '',
    examples: [{ id: 'preset-chart-' + sample.id, title: sample.example, notes: sample.notes, tags: [sample.title], snapshot }],
  };
});

export function modelPresetMarks(snapshot: JournalSnapshot): ChartMark[] {
  if (!snapshot.demo) return [];
  const sample = examples.find(item => item.ticker === snapshot.ticker);
  return sample?.marks.flatMap(([index, label]) => {
    const point = snapshot.prices[index];
    return point ? [{ date: point.date, value: point.value, label }] : [];
  }) ?? [];
}
