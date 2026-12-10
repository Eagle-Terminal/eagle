import { isWeekday, shiftCalendarDays } from './calendarDates.ts';
import type { GrotectionPrices } from './grotection.ts';
import { wobble } from './cyclePreview.ts';

/**
 * Índices de demonstração até existir a composição de verdade. Os papéis vêm na ordem do
 * peso, que é o que a linha dos líderes usa para pegar os dez maiores.
 */
export const GROTECTION_INDEXES = [
  { id: 'SPY', name: 'S&P 500', members: 60 },
  { id: 'QQQ', name: 'Nasdaq 100', members: 48 },
  { id: 'DIA', name: 'Dow 30', members: 30 },
  { id: 'IWM', name: 'Russell 2000', members: 64 },
] as const;

const PREVIEW_DAYS = 420;
const PREVIEW_LAST = '2026-12-09';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Papéis inventados, com nome preso à posição, para o painel não mudar a cada abertura. */
export const previewMembers = (index: string, members: number) =>
  Array.from({ length: members }, (_, position) =>
    `${index[0]}${LETTERS[Math.floor(position / 26) % 26]}${LETTERS[position % 26]}`);

/**
 * Preços de demonstração: um fator de mercado que todo mundo segue, mais a vida de cada
 * papel. Os dez primeiros, que são os líderes, seguem o mercado de mais perto — é por isso
 * que a linha deles vira antes do resto.
 */
export function previewGrotectionPrices(symbols: string[], days = PREVIEW_DAYS, last = PREVIEW_LAST): GrotectionPrices {
  const dates: string[] = [];
  for (let back = 0; dates.length < days; back++) {
    const date = shiftCalendarDays(last, -back);
    if (isWeekday(date)) dates.unshift(date);
  }
  /* Cada índice entra no ciclo em um ponto diferente, senão todos liam a mesma coisa. */
  const seed = (symbols[0] ?? 'A').charCodeAt(0) % 11;
  const market = dates.map((_, day) =>
    0.9 * Math.sin(day / 34 + seed * 1.1) + 0.5 * Math.sin(day / 13 + 1.1 + seed) + 0.25 * Math.sin(day / 6));
  const prices: GrotectionPrices = {};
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
