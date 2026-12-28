import type { Indicator } from './chartSettings.ts';

/**
 * The last result of each study, kept while the inputs it was computed from are the same objects. The panel applies its
 * studies again whenever anything they may depend on arrives (a benchmark, the daily bars, an event), and most of them
 * use none of it. Bars are never changed in place: a new block, a tick or a correction is a new array, so it is always
 * computed again, over the whole series.
 */
export class StudyResults {
  private kept = new Map<string, { inputs: readonly unknown[]; value: unknown }>();

  get<T>(id: string, inputs: readonly unknown[], compute: () => T): T {
    const last = this.kept.get(id);
    if (last && last.inputs.length === inputs.length && last.inputs.every((input, i) => Object.is(input, inputs[i]))) return last.value as T;
    const value = compute();
    this.kept.set(id, { inputs, value });
    return value;
  }

  /** Forgets the studies no longer on the chart. */
  keepOnly(ids: ReadonlySet<string>): void {
    for (const id of this.kept.keys()) if (!ids.has(id)) this.kept.delete(id);
  }
}

/** The daily bars, when the study reads them (technicalStudies.ts, studies.ts); a study not listed here must not. */
export const dailyInput = <T>({ kind, kma }: Indicator, daily: T): T | null =>
  kind === 'levels' || kind === 'standardPivots' || kind === 'trendTemplate' ||
  kma && Object.values(kma.lines).some(lines => lines?.some(line => line.on && line.lowerTf)) ? daily : null;

/** `next`, or `previous` when both hold the same bars: a filtered copy with nothing new is not a change. */
export const sameBars = <T>(previous: readonly T[] | undefined, next: T[]): T[] =>
  previous && previous.length === next.length && next.every((bar, i) => bar === previous[i]) ? previous as T[] : next;
