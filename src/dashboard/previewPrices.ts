import { isWeekday, shiftCalendarDays } from './calendarDates.ts';
import { wobble } from './cyclePreview.ts';

/** Fechamentos de demonstração, usados por quem precisa de uma cesta de papéis para mostrar. */
export type PreviewCloses = Record<string, Record<string, number>>;
export const PREVIEW_DAYS = 420;
export const PREVIEW_LAST = '2026-12-09';

/**
 * Preços de demonstração: um fator de mercado que todo mundo segue, mais a vida de cada
 * papel. Os dez primeiros, que são os líderes, seguem o mercado de mais perto — é por isso
 * que a linha deles vira antes do resto.
 */
export function previewCloses(symbols: string[], days = PREVIEW_DAYS, last = PREVIEW_LAST): PreviewCloses {
  const dates: string[] = [];
  for (let back = 0; dates.length < days; back++) {
    const date = shiftCalendarDays(last, -back);
    if (isWeekday(date)) dates.unshift(date);
  }
  /* Cada índice entra no ciclo em um ponto diferente, senão todos liam a mesma coisa. */
  const seed = (symbols[0] ?? 'A').charCodeAt(0) % 11;
  const market = dates.map((_, day) =>
    0.9 * Math.sin(day / 34 + seed * 1.1) + 0.5 * Math.sin(day / 13 + 1.1 + seed) + 0.25 * Math.sin(day / 6));
  const prices: PreviewCloses = {};
  symbols.forEach((symbol, position) => {
    /* O passo de cada papel é o que separa um do outro no prazo longo: quem anda para cima
       fica acima da média de 200, quem anda para baixo fica abaixo, e a amplitude se espalha. */
    const beta = position < 10 ? 1.2 : 0.5 + (position % 7) * 0.15;
    const drift = ((((position * 5) + seed) % 9) - 4) * 0.00028;
    const closes: Record<string, number> = {};
    let close = 40 + (position % 23) * 7;
    dates.forEach((date, day) => {
      const own = 0.9 * Math.sin(day / (9 + position % 13) + position) + 1.2 * wobble(day * 31 + position);
      close *= 1 + drift + beta * market[day] * 0.0022 + own * 0.0042;
      closes[date] = Number(close.toFixed(2));
    });
    prices[symbol] = closes;
  });
  return prices;
}
