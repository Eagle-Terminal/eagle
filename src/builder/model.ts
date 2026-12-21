import { MAX_PERIOD, methods, sources } from './script.ts';
export { methods, sources };
export const colors = ['#e0b669', '#51ceab', '#6faaff', '#b69bff', '#f28186', '#edf0f5'];
export type Metric = { source: keyof typeof sources; method: keyof typeof methods; period: number };
export type IndicatorDesign<T> = { type: 'indicator'; metric: T; style: 'line' | 'bars' };

export function validMetric(metric: Metric) {
  return metric && typeof metric.source === 'string' && Object.hasOwn(sources, metric.source)
    && typeof metric.method === 'string' && Object.hasOwn(methods, metric.method)
    && Number.isInteger(metric.period) && metric.period >= 1 && metric.period <= MAX_PERIOD;
}
