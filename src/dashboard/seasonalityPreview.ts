import { isWeekday, shiftCalendarDays } from './calendarDates.ts';
import type { SeasonalityCloses } from './seasonality.ts';

/**
 * Série de demonstração: vinte anos de fechamentos diários por ticker, gerados
 * sempre do mesmo jeito para o mesmo símbolo. Entra no lugar da fonte real até
 * a API chegar, e é por isso que o painel se anuncia como dado simulado.
 */
const PREVIEW_START = '2006-01-02';
const PREVIEW_DAYS = 20 * 365 + 5;

const seedOf = (ticker: string) => [...ticker].reduce((total, letter) => (total * 31 + letter.charCodeAt(0)) % 9973, 7);

export function previewSeasonalityCloses(ticker: string): SeasonalityCloses {
  const seed = seedOf(ticker);
  const closes: SeasonalityCloses = {};
  let close = 40 + seed % 180;
  for (let day = 0; day <= PREVIEW_DAYS; day++) {
    const date = shiftCalendarDays(PREVIEW_START, day);
    if (!isWeekday(date)) continue;
    const month = Number(date.slice(5, 7));
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
    // Um fundo de alta, um ciclo anual pelo mês, um viés por dia da semana e um ruído preso ao seed.
    const year = Number(date.slice(0, 4));
    const trend = .0003;
    // O peso do ciclo anual gira devagar com os anos, para 20Y, 10Y e 5Y nao sairem iguais.
    const phase = seed * .07 + (year - 2006) * .22;
    const yearly = (.0011 + .0009 * Math.sin((year - 2006) * .5 + seed)) * Math.sin((month - 1) / 12 * Math.PI * 2 + phase);
    const weekly = .0004 * Math.cos(weekday + seed * .31);
    const noise = .004 * Math.sin(day * .97 + seed) * Math.cos(day * .013 + seed * .5);
    close *= 1 + trend + yearly + weekly + noise;
    closes[date] = Number(close.toFixed(4));
  }
  return closes;
}
