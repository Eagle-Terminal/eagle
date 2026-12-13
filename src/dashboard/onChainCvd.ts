/**
 * On-Chain CVD: a soma corrida do líquido de cada balde. Começa do zero na ponta da
 * janela e vai somando o que foi comprado menos o que foi vendido, então a linha subindo
 * é dinheiro entrando e a linha caindo é dinheiro saindo — sem olhar o preço.
 *
 * O preço vai atrás, na escala dele. É dessa comparação que sai a leitura: preço subindo
 * com a linha caindo é gente vendendo na força; preço caindo com a linha subindo é gente
 * comprando na queda.
 */
import type { DexBucket } from './dexFlow.ts';

export type CvdPoint = { at: string; cvd: number; delta: number; price?: number };

/** A soma corrida, do começo da janela até a ponta. */
export function cvdSeries(buckets: DexBucket[]): CvdPoint[] {
  let running = 0;
  return buckets.map(bucket => {
    const delta = bucket.buy - bucket.sell;
    running += delta;
    return { at: bucket.at, cvd: running, delta, price: bucket.price };
  });
}

export type CvdDivergence = 'selling' | 'buying' | 'aligned';

export const CVD_DIVERGENCE: Record<CvdDivergence, { name: string; note: string }> = {
  selling: { name: 'Selling into strength', note: 'Price up while the money is leaving' },
  buying: { name: 'Buying the dip', note: 'Price down while the money is coming in' },
  aligned: { name: 'In line', note: 'Price and flow pointing the same way' },
};

/** Quanto o preço precisa andar para a divergência valer alguma coisa. */
export const CVD_MOVE = 0.3;

export type CvdReading = {
  /** Onde a linha está no fim da janela. */
  cvd: number;
  /** O pico e o fundo da linha dentro da janela. */
  peak: CvdPoint;
  trough: CvdPoint;
  /** Quanto o preço andou na janela, em %. */
  priceChange?: number;
  divergence: CvdDivergence;
};

export function cvdReading(points: CvdPoint[]): CvdReading | undefined {
  const last = points[points.length - 1];
  if (!last) return undefined;
  const peak = points.reduce((found, point) => point.cvd > found.cvd ? point : found, points[0]);
  const trough = points.reduce((found, point) => point.cvd < found.cvd ? point : found, points[0]);
  const first = points.find(point => point.price !== undefined);
  const priceChange = first?.price !== undefined && last.price !== undefined
    ? (last.price / first.price - 1) * 100 : undefined;
  const divergence: CvdDivergence = priceChange === undefined ? 'aligned'
    : priceChange > CVD_MOVE && last.cvd < 0 ? 'selling'
    : priceChange < -CVD_MOVE && last.cvd > 0 ? 'buying'
    : 'aligned';
  return { cvd: last.cvd, peak, trough, priceChange, divergence };
}
