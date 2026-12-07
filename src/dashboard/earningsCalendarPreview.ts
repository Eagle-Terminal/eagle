import { PREVIEW_EXTREME_COMPANIES } from './marketPreview.ts';
import { earningsMonday, shiftEarningsDate } from './earningsCalendar.ts';
import type { EarningsEvent } from './earningsCalendar.ts';

const companyNames: Record<string, string> = {
  ORBX: 'Orbex Systems', NRTX: 'Nortex Circuits', LUMA: 'Luma Energy',
  VYRA: 'Vyra Infrastructure', QORA: 'Qora Software', VELX: 'Velox Robotics',
};

// Preview only. Dates are relative to the displayed week and the figures are simulated.
export function previewEarnings(today: string): EarningsEvent[] {
  const monday = earningsMonday(today);
  return Object.entries(PREVIEW_EXTREME_COMPANIES).slice(0, 60).map(([symbol, company], index) => {
    const date = shiftEarningsDate(monday, (Math.floor(index / 20) - 1) * 7 + Math.floor(index % 20 / 4));
    const timing = index % 4 < 2 ? 'BMO' : 'AMC';
    const reported = date < today || (date === today && timing === 'BMO');
    const eps = .55 + (index * 17 % 36) / 10;
    const sales = (120 + index * 43 % 790) * 10_000_000;
    const epsDifference = [0, .08, -.06, .27, -.24, .12, -.04, .05][index % 8];
    const actual = { eps: Math.round(eps * (1 + epsDifference) * 100) / 100, sales: Math.round(sales * (1 + (index % 9 - 3) / 100)) };
    return {
      date, symbol, company: companyNames[symbol] ?? symbol + ' Holdings', sector: company.sector,
      timing, certainty: index % 5 === 0 ? 'Estimated' : 'Confirmed',
      marketCap: 180 + (index * 311 % 1_020) * 98,
      estimate: reported && index % 11 === 0 ? { sales } : { eps, sales },
      priorYear: { eps: eps / (1 + (index % 11 - 3) / 12), sales: sales / (1 + (index % 9 - 2) / 24) },
      actual: reported ? actual : undefined,
      bigSurprise: reported && (index % 8 === 3 || index % 8 === 4),
    };
  });
}
