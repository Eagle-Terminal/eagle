import { change, finite } from './inputs.ts';

export function strengthScore(input: { bars?: readonly { close: number }[] }, days: number, weighted: boolean) {
  const closes = input.bars ?? [];
  const end = closes.at(-1)?.close;
  const start = closes.at(-1 - days)?.close;
  if (!weighted || days <= 21) return change(end, start);
  const months = days / 21;
  let total = 0, weights = 0;
  for (let i = 0; i < months; i++) {
    const ret = change(closes.at(-1 - i * 21)?.close, closes.at(-1 - (i + 1) * 21)?.close);
    if (!finite(ret)) return undefined;
    total += ret * (months - i);
    weights += months - i;
  }
  return total / weights;
}

export function percentile(value: number, scores: readonly number[]) {
  const below = scores.filter(score => score < value).length;
  const tied = scores.filter(score => score === value).length;
  return scores.length === 1 ? 99 : Math.round(1 + 98 * (below + (tied - 1) / 2) / (scores.length - 1));
}
