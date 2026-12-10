import { WORLD_BAND, WORLD_MARKETS } from './worldMarkets.ts';
import type { CountryQuote, WorldRange } from './worldMarkets.ts';

/**
 * O mapa de demonstração, até existir uma fonte de índices ligada.
 *
 * Não é sorteio solto: a sessão do dia tem um humor global, cada região tem o seu por
 * cima, e só então vem o que é de cada praça. É assim que um mapa de verdade se parece
 * — a Ásia inteira vermelha enquanto a Europa segura, e não um salpicado sem sentido.
 */

/** FNV-1a: mesma palavra, mesmo número, sempre. */
function seed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Ruído de -1 a 1, amassado para o meio: dia de ponta é raro. */
function noise(text: string): number {
  const value = seed(text) / 0xffffffff;
  const centred = (value + seed(`${text}·`) / 0xffffffff) / 2;
  return (centred * 2 - 1) * 1.6;
}

/** A sessão que a janela está olhando, para a série não mudar a cada abertura. */
export function previewWorldDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function previewWorldQuotes(range: WorldRange, day = previewWorldDay()): CountryQuote[] {
  const band = WORLD_BAND[range];
  const mood = noise(`${day}|${range}|world`);
  const round = (value: number) => Number((value * band * 0.6).toFixed(2));
  return WORLD_MARKETS.map(country => {
    const region = noise(`${day}|${range}|${country.region}`);
    const own = noise(`${day}|${range}|${country.code}`);
    const pulse = 0.45 * mood + 0.35 * region + 0.55 * own;
    const indexes = country.indexes.map((item, position) => ({
      ...item,
      /* Índice da mesma praça anda junto: o que muda é o tanto, não o lado. */
      change: round(pulse * (position ? 0.88 : 1) + 0.22 * noise(`${day}|${range}|${item.symbol}`)),
    }));
    return { id: country.id, change: indexes[0].change, indexes };
  });
}
