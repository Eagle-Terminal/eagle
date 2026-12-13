import { catalogRows } from './catalogData.ts';

export const metricCatalog = catalogRows.map(([id, name, category, family, labIds, marketSurgeName, marketSurgeIds, domain, source, inputs, logic]) => ({
  id, name, category, family, labIds, marketSurgeName, marketSurgeIds, domain, source, inputs, logic,
  formulaKey: id.replace('-', '_'),
}));

export type Metric = typeof metricCatalog[number];
export const metricById: ReadonlyMap<string, Metric> = new Map(metricCatalog.map(metric => [metric.id, metric]));
