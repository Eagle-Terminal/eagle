/**
 * DEX Relative Volume: o giro de agora comparado com o que costuma ser nessa hora do
 * dia. Volume sozinho não diz nada — meia bilhão num token é muito, noutro é terça-feira
 * à tarde —, então a caixa divide o balde pelo que é normal naquele horário e mostra em
 * vezes: 1× é a rotina, 3× é alguém mexendo.
 *
 * O normal sai da mediana, não da média, senão um estouro de ontem estraga a régua de
 * hoje. E a comparação é sempre com o mesmo pedaço do dia, porque a rede tem horário
 * movimentado como qualquer outro mercado.
 */
import { dexBucketsBy, dexWindowOf } from './dexFlow.ts';
import type { DexBucket } from './dexFlow.ts';

export type RvolPoint = {
  at: string;
  /** O giro do balde: comprado mais vendido. */
  volume: number;
  /** O que esse pedaço do dia costuma girar. */
  usual: number;
  /** Quantas vezes o normal. */
  ratio: number;
  /** De que lado o balde pendeu, para pintar a barra. */
  net?: number;
};

export type PoolVolumeBar = { at: string; volume: number };

export const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const RVOL_STATES = [
  { id: 'quiet', name: 'Quiet', from: 0 },
  { id: 'normal', name: 'Normal', from: 0.6 },
  { id: 'busy', name: 'Busy', from: 1.4 },
  { id: 'spike', name: 'Spike', from: 2.5 },
] as const;

export type RvolState = typeof RVOL_STATES[number]['id'];

export const rvolState = (ratio: number): RvolState =>
  [...RVOL_STATES].reverse().find(state => ratio >= state.from)?.id ?? 'quiet';

export const rvolStateName = (state: RvolState) => RVOL_STATES.find(item => item.id === state)?.name ?? '';

/**
 * A régua: para cada pedaço do dia, quanto aquele pedaço costuma girar na série inteira.
 * Em balde de um dia tem só um pedaço, então a régua vira o dia normal do token.
 */
export function rvolProfile(history: DexBucket[], bucket: number): number[] {
  const cycle = Math.max(1, Math.round(24 / bucket));
  const slots: number[][] = Array.from({ length: cycle }, () => []);
  /* A série vem do mais velho para o mais novo, e o balde é contado da ponta para trás. */
  history.forEach((item, position) => {
    const slot = (history.length - 1 - position) % cycle;
    slots[slot].push(item.buy + item.sell);
  });
  return slots.map(values => median(values));
}

export function rvolSeries(buckets: DexBucket[], window: string, now?: Date): RvolPoint[] {
  const range = dexWindowOf(window);
  const history = dexBucketsBy(buckets, range.bucket, 0, now);
  if (!history.length) return [];
  const profile = rvolProfile(history, range.bucket);
  const cycle = profile.length;
  const shown = dexBucketsBy(buckets, range.bucket, range.hours, now);
  const skip = history.length - shown.length;
  return shown.map((item, position) => {
    const volume = item.buy + item.sell;
    const usual = profile[(history.length - 1 - (skip + position)) % cycle] || 0;
    return { at: item.at, volume, usual, ratio: usual ? volume / usual : 0, net: item.buy - item.sell };
  });
}

export function rvolFromPoolVolume(history: readonly PoolVolumeBar[], window: string): RvolPoint[] {
  const { bucket, hours } = dexWindowOf(window);
  const size = bucket * 3_600_000;
  const groups = new Map<number, { volume: number; hours: Set<number> }>();
  for (const bar of history) {
    const time = Date.parse(bar.at);
    if (!Number.isFinite(time)) continue;
    const start = Math.floor(time / size) * size;
    const current = groups.get(start) ?? { volume: 0, hours: new Set<number>() };
    if (current.hours.has(time)) continue;
    current.hours.add(time);
    current.volume += bar.volume;
    groups.set(start, current);
  }
  const complete = [...groups].filter(([, group]) => group.hours.size === bucket).sort(([a], [b]) => a - b);
  const latest = complete.at(-1)?.[0];
  if (latest === undefined) return [];
  const periods = new Map<number, number[]>();
  for (const [time, item] of complete) {
    if (time < latest - 30 * 86_400_000 || time === latest) continue;
    const slot = new Date(time).getUTCHours();
    const samples = periods.get(slot) ?? [];
    samples.push(item.volume);
    periods.set(slot, samples);
  }
  return complete.flatMap(([time, item]) => {
    if (time <= latest - hours * 3_600_000) return [];
    const samples = periods.get(new Date(time).getUTCHours()) ?? [];
    if (samples.length < 7) return [];
    const usual = median(samples);
    return usual > 0 ? [{ at: new Date(time).toISOString(), volume: item.volume, usual, ratio: item.volume / usual }] : [];
  });
}

export type RvolReading = {
  /** O balde da ponta, que é onde o mercado está agora. */
  now: RvolPoint;
  /** A janela inteira contra a régua dela. */
  window: number;
  peak: RvolPoint;
  state: RvolState;
  volume: number;
};

export function rvolReading(points: RvolPoint[]): RvolReading | undefined {
  const last = points[points.length - 1];
  if (!last) return undefined;
  const volume = points.reduce((total, item) => total + item.volume, 0);
  const usual = points.reduce((total, item) => total + item.usual, 0);
  const peak = points.reduce((found, item) => item.ratio > found.ratio ? item : found, points[0]);
  return { now: last, window: usual ? volume / usual : 0, peak, state: rvolState(last.ratio), volume };
}
