import { useLayoutEffect, useMemo, useState } from 'react';
import type { PineResult } from '../builder/pineRuntime.ts';
import type { StudyOutput } from './technicalStudies.ts';
import type { BuilderPineMarket } from './builderPineMarket.ts';
import type { BuilderPineReply, BuilderPineStudy } from './builderPineRuntime.ts';

export type { BuilderPineStudy } from './builderPineRuntime.ts';

type Entry = { output?: StudyOutput; graphics?: PineResult; inputs?: string[]; overlay?: boolean; error?: string };
type Batch = BuilderPineMarket & { studies: readonly BuilderPineStudy[] };
type Snapshot = { batch: Batch; results: ReadonlyMap<string, Entry> };
const empty: ReadonlyMap<string, Entry> = new Map();

function entry(reply: BuilderPineReply): Entry {
  if ('error' in reply) return reply;
  return { ...reply, output: withReadout(reply.output) };
}

function withReadout(output: Omit<StudyOutput, 'readout'>): StudyOutput {
  return { ...output, readout: index => output.lines.map(line => ({
    label: line.options.badgeName, value: line.data[index]?.value ?? NaN,
  })) };
}

function sameScript(a: BuilderPineStudy, b: BuilderPineStudy) {
  return a.source === b.source && (a.inputs === b.inputs || JSON.stringify(a.inputs) === JSON.stringify(b.inputs));
}

function sameMarket(a: Batch, b: Batch) {
  return a.symbol === b.symbol && a.timeframe === b.timeframe && a.utc === b.utc && a.extended === b.extended;
}

function aligned(a: Batch, b: Batch) {
  return a.bars === b.bars || a.bars.length <= b.bars.length && a.bars.every((bar, i) => bar.time === b.bars[i].time);
}

// A history refresh can prepend or trim bars. Until the worker replies, only
// carry over simple plots and painted candles at matching timestamps. Drawings
// use bar indices and must wait for the worker to rebuild their geometry.
export function visibleBuilderResults(snapshot: Snapshot | undefined, batch: Batch | undefined): ReadonlyMap<string, Entry> {
  if (!snapshot || !batch || !sameMarket(snapshot.batch, batch)) return empty;
  if (snapshot.batch === batch) return snapshot.results;
  const unchanged = aligned(snapshot.batch, batch);
  let indices: (number | undefined)[] | undefined;
  const visible = new Map<string, Entry>();
  for (const study of batch.studies) {
    const result = snapshot.results.get(study.id);
    const previous = snapshot.batch.studies.find(old => old.id === study.id && old.source === study.source);
    if (!result || !previous) continue;
    const colors = result.output?.barColors;
    if (unchanged && (colors || sameScript(study, previous))) {
      visible.set(study.id, result);
      continue;
    }
    if (!result.output || (!colors && (!sameScript(study, previous) || result.graphics || !result.output.lines.length))) continue;
    if (!indices) {
      const byTime = new Map(snapshot.batch.bars.map((bar, index) => [bar.time, index]));
      indices = batch.bars.map(bar => byTime.get(bar.time));
      if (indices.every(index => index === undefined)) return empty;
    }
    const matches = indices;
    const lines = result.output.lines.map(line => ({ ...line, data: matches.map(index =>
      index === undefined ? { value: NaN } : line.data[index] ?? { value: NaN }) }));
    visible.set(study.id, { overlay: result.overlay, inputs: result.inputs, output: withReadout({
      ...result.output, lines, barColors: colors?.length
        ? matches.map(index => index === undefined ? undefined : colors[index]) : undefined,
    }) });
  }
  return visible.size ? visible : empty;
}

// One worker per active chart. Identical studies share a calculation, while
// each instance retains its own style and pane. An incoming live quote replaces
// the queued quote instead of repeatedly interrupting a calculation in progress.
export function builderPineRunner(publish: (snapshot: Snapshot | undefined) => void) {
  let running: Batch | undefined, queued: Batch | undefined;
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  function terminate() {
    generation++;
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
    running = queued = undefined;
  }
  function start(batch: Batch) {
    running = batch;
    const active = ++generation;
    const { studies, ...market } = batch;
    const results = new Map<string, Entry>();
    function next() {
      if (generation !== active) return;
      const current = studies.find(study => !results.has(study.id));
      if (!current) {
        running = undefined;
        const latest = queued;
        queued = undefined;
        if (latest) start(latest);
        return;
      }
      const study = current;
      let done = false;
      function complete(reply: BuilderPineReply, discard = false) {
        if (done || generation !== active) return;
        done = true;
        clearTimeout(timer);
        if (discard) {
          worker?.terminate();
          worker = undefined;
        }
        const value = entry(reply);
        for (const instance of studies) if (sameScript(instance, study)) results.set(instance.id, value);
        if (results.size === studies.length) publish({ batch, results });
        next();
      }
      try {
        const first = !worker || !results.size;
        worker ??= new Worker(new URL('./builderPine.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<BuilderPineReply>) => complete(data);
        worker.onerror = worker.onmessageerror = () => complete({ error: 'Could not run the indicator worker.' }, true);
        timer = setTimeout(() => complete({ error: 'Indicator exceeded the 5 second limit.' }, true), 5000);
        worker.postMessage(first ? { ...market, ...study } : study);
      } catch {
        complete({ error: 'An isolated worker is required to run this indicator.' }, true);
      }
    }
    next();
  }
  return {
    terminate,
    submit(batch?: Batch) {
      if (!batch) {
        terminate();
        publish(undefined);
        return;
      }
      const prior = running;
      if (prior && sameMarket(prior, batch) && aligned(prior, batch) && batch.studies.length === prior.studies.length &&
          batch.studies.every((study, i) => study.id === prior.studies[i].id && sameScript(study, prior.studies[i]))) {
        queued = batch;
        return;
      }
      if (prior) terminate();
      start(batch);
    },
  };
}

export function useBuilderPine(studies: readonly BuilderPineStudy[], bars: BuilderPineMarket['bars'], symbol: string,
  timeframe: BuilderPineMarket['timeframe'], daily: BuilderPineMarket['daily'], utc: boolean, extended: boolean, liveThrough?: number) {
  const batch = useMemo(() => studies.length && bars.length && symbol
    ? { studies, bars, symbol, timeframe, daily, utc, extended, liveThrough } : undefined,
  [studies, bars, symbol, timeframe, daily, utc, extended, liveThrough]);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const runner = useMemo(() => builderPineRunner(setSnapshot), []);
  useLayoutEffect(() => runner.terminate, [runner]);
  useLayoutEffect(() => runner.submit(batch), [batch, runner]);
  return useMemo(() => visibleBuilderResults(snapshot, batch), [snapshot, batch]);
}
