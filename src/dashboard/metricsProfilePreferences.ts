import type { MarketData } from './marketData.ts';

export const assetClasses = ['Stocks', 'Currencies', 'ETFs', 'Commodities', 'Indices', 'Futures', 'CFDs', 'Options', 'Bonds', 'Crypto', 'Funds', 'Other'] as const;
export type AssetClass = typeof assetClasses[number];

export const METRICS_PROFILE_LIMIT = 30;
export const METRIC_COLUMN_LIMIT = 8;
export const METRIC_COLUMN_ROW_LIMIT = 60;
export const METRICS_PROFILE_NAME_LIMIT = 80;
export type MetricDividerStyle = { orientation: 'horizontal' | 'vertical'; length: number; unit?: 'px'; thickness?: number };
export type MetricsPreferences = {
  hiddenFundamentals?: string[];
  metricsAnnual?: boolean;
  closedMetricGroups?: string[];
  metricLayout?: string[][];
  metricDividerStyles?: Record<string, MetricDividerStyle>;
};
export type MetricsProfile = MetricsPreferences & { id: string; name: string; pinned?: boolean };

export function metricsAssetClass(data: MarketData, symbol: string | null) {
  if (!symbol) return undefined;
  return data.assetClasses?.[symbol] ?? data.companies?.[symbol]?.assetClass;
}

export function activeMetricsTemplate(data: MarketData, symbol: string | null) {
  const category = metricsAssetClass(data, symbol);
  const template = category ? data.metricsClassTemplates?.[category] : undefined;
  return template === null ? undefined : template ?? data.activeMetricsProfile;
}

export function validAssetPreferences(data: MarketData, validTicker: (symbol: string) => boolean) {
  const classes = data.assetClasses;
  const templates = data.metricsClassTemplates;
  return (classes === undefined || !!classes && typeof classes === 'object' && !Array.isArray(classes) &&
    Object.entries(classes).every(([symbol, category]) => validTicker(symbol) && assetClasses.includes(category))) &&
    (templates === undefined || !!templates && typeof templates === 'object' && !Array.isArray(templates) &&
      Object.entries(templates).every(([category, id]) => assetClasses.includes(category as AssetClass) &&
        (id === null || data.metricsProfiles?.some(profile => profile.id === id))));
}

export function metricsPreferences(data: MarketData, id: string | undefined): MetricsPreferences {
  return data.metricsProfiles?.find(profile => profile.id === id) ?? data;
}

export function changeMetricsPreferences(data: MarketData, id: string | undefined, change: (preferences: MetricsPreferences) => MetricsPreferences): MarketData {
  if (id === undefined) return { ...data, ...change(data) };
  return { ...data, metricsProfiles: data.metricsProfiles?.map(profile => profile.id === id ? { ...profile, ...change(profile) } : profile) };
}

export function canCreateMetricsProfile(name: string, profiles: readonly MetricsProfile[]) {
  const key = name.trim().toLowerCase();
  return !!key && key !== 'default' && name.trim().length <= METRICS_PROFILE_NAME_LIMIT &&
    profiles.length < METRICS_PROFILE_LIMIT && !profiles.some(profile => profile.name.trim().toLowerCase() === key);
}

export function validMetricsPreferences(preferences: MetricsPreferences) {
  const { closedMetricGroups, hiddenFundamentals, metricsAnnual, metricLayout, metricDividerStyles } = preferences;
  return (closedMetricGroups === undefined || Array.isArray(closedMetricGroups) && closedMetricGroups.length <= 5 &&
      closedMetricGroups.every(group => typeof group === 'string')) &&
    (hiddenFundamentals === undefined || Array.isArray(hiddenFundamentals) && hiddenFundamentals.length <= 30 &&
      hiddenFundamentals.every(label => typeof label === 'string' && label.length <= 80)) &&
    (metricLayout === undefined || Array.isArray(metricLayout) && metricLayout.length >= 2 && metricLayout.length <= METRIC_COLUMN_LIMIT &&
      metricLayout.every(column => Array.isArray(column) && column.length <= METRIC_COLUMN_ROW_LIMIT &&
        column.every(label => typeof label === 'string' && label.length <= 80)) &&
      new Set(metricLayout.flat()).size === metricLayout.flat().length) &&
    (metricDividerStyles === undefined || metricDividerStyles && typeof metricDividerStyles === 'object' && !Array.isArray(metricDividerStyles) &&
      Object.entries(metricDividerStyles).every(([id, style]) => id.startsWith('separator:') && metricLayout?.some(column => column.includes(id)) &&
        style && (style.orientation === 'horizontal' || style.orientation === 'vertical') &&
        (style.unit === undefined || style.unit === 'px') && Number.isSafeInteger(style.length) && style.length >= 10 &&
        (style.thickness === undefined || Number.isInteger(style.thickness) && style.thickness >= 1 && style.thickness <= 8))) &&
    (metricsAnnual === undefined || typeof metricsAnnual === 'boolean');
}

export function validMetricsProfiles(profiles: MetricsProfile[] | undefined, activeId: string | undefined) {
  if (profiles === undefined) return activeId === undefined;
  if (!Array.isArray(profiles) || profiles.length > METRICS_PROFILE_LIMIT ||
    !profiles.every(profile => profile && typeof profile.id === 'string' && !!profile.id && profile.id.length <= 80 &&
      typeof profile.name === 'string' && canCreateMetricsProfile(profile.name, []) &&
      (profile.pinned === undefined || typeof profile.pinned === 'boolean') && validMetricsPreferences(profile))) return false;
  return new Set(profiles.map(profile => profile.id)).size === profiles.length &&
    new Set(profiles.map(profile => profile.name.trim().toLowerCase())).size === profiles.length &&
    (activeId === undefined || profiles.some(profile => profile.id === activeId));
}
