/**
 * DEX Liquidity Depth: quanto dinheiro está parado nas poças em volta do preço de agora.
 * De um lado o que compra se o preço cair, do outro o que vende se o preço subir, somado
 * conforme se anda para longe do meio — é o que decide se dá para entrar com tamanho sem
 * derrubar o preço na própria cara.
 *
 * A distância é medida em pontos-base do meio (100 bps = 1%), que é como a poça é
 * montada; o degrau guarda só o que tem naquela faixa e a curva soma do meio para fora.
 */

/** O que existe numa faixa de preço, não o acumulado. */
export type DepthStep = { bps: number; bid: number; ask: number };

export type DepthBook = { token: string; price: number; at: string; steps: DepthStep[] };

export const DEPTH_RANGES = [
  { id: '1', name: '±1%', bps: 100 },
  { id: '2', name: '±2%', bps: 200 },
  { id: '5', name: '±5%', bps: 500 },
  { id: '10', name: '±10%', bps: 1000 },
];

export const depthRangeOf = (id: string) => DEPTH_RANGES.find(range => range.id === id) ?? DEPTH_RANGES[1];

export const DEPTH_SIZES = [
  { id: '100K', name: '$100K', usd: 100_000 },
  { id: '500K', name: '$500K', usd: 500_000 },
  { id: '1M', name: '$1M', usd: 1_000_000 },
  { id: '5M', name: '$5M', usd: 5_000_000 },
];

export const depthSizeOf = (id: string) => DEPTH_SIZES.find(size => size.id === id) ?? DEPTH_SIZES[2];

export type DepthSettings = { token: string; range: string; size: string };
export const defaultDepth: DepthSettings = { token: 'WETH', range: '2', size: '1M' };

export function validDepth(value: unknown): value is DepthSettings {
  if (!value || typeof value !== 'object') return false;
  const { token, range, size } = value as DepthSettings;
  return typeof token === 'string' && /^[A-Z0-9]{2,10}$/.test(token)
    && DEPTH_RANGES.some(item => item.id === range)
    && DEPTH_SIZES.some(item => item.id === size);
}

export function validDepthBook(value: unknown): value is DepthBook {
  if (!value || typeof value !== 'object') return false;
  const { token, price, at, steps } = value as DepthBook;
  return typeof token === 'string'
    && typeof price === 'number' && Number.isFinite(price) && price > 0
    && typeof at === 'string' && !Number.isNaN(Date.parse(at))
    && Array.isArray(steps) && steps.length <= 2000 && steps.every(step =>
      !!step && typeof step === 'object'
      && typeof step.bps === 'number' && Number.isFinite(step.bps) && step.bps > 0
      && typeof step.bid === 'number' && Number.isFinite(step.bid) && step.bid >= 0
      && typeof step.ask === 'number' && Number.isFinite(step.ask) && step.ask >= 0);
}

/** Um ponto da curva: a que distância do meio e quanto já foi somado até ali. */
export type DepthPoint = { bps: number; bid: number; ask: number };

/** Soma do meio para fora, cortando onde a pessoa mandou. */
export function depthCurve(book: DepthBook | undefined, bps: number): DepthPoint[] {
  if (!book) return [];
  const steps = [...book.steps].filter(step => step.bps <= bps).sort((first, second) => first.bps - second.bps);
  let bid = 0;
  let ask = 0;
  return steps.map(step => {
    bid += step.bid;
    ask += step.ask;
    return { bps: step.bps, bid, ask };
  });
}

export type DepthTotals = {
  bid: number;
  ask: number;
  /** Para que lado o livro está mais gordo, de -100 (só venda) a +100 (só compra). */
  skew: number;
};

export function depthTotals(curve: DepthPoint[]): DepthTotals {
  const last = curve[curve.length - 1];
  const bid = last?.bid ?? 0;
  const ask = last?.ask ?? 0;
  return { bid, ask, skew: bid + ask ? (bid - ask) / (bid + ask) * 100 : 0 };
}

/**
 * Quanto o preço anda para engolir uma ordem desse tamanho, em pontos-base. Comprar come
 * o lado da venda; vender come o lado da compra. Se o livro acabar antes, devolve
 * undefined — não existe preço para esse tamanho ali dentro.
 */
export function depthSlippage(book: DepthBook | undefined, side: 'buy' | 'sell', usd: number): number | undefined {
  if (!book || usd <= 0) return undefined;
  const steps = [...book.steps].sort((first, second) => first.bps - second.bps);
  let filled = 0;
  let edge = 0;
  for (const step of steps) {
    const here = side === 'buy' ? step.ask : step.bid;
    if (filled + here >= usd) {
      /* A última faixa quase nunca é comida inteira: conta a parte que coube. */
      const part = here ? (usd - filled) / here : 1;
      return edge + (step.bps - edge) * part;
    }
    filled += here;
    edge = step.bps;
  }
  return undefined;
}
