import type { MarketData } from './marketData.ts';
import { metricSections } from '../metrics/metricSections.ts';

export const assetClasses = ['Stocks', 'Currencies', 'ETFs', 'Commodities', 'Indices', 'Futures', 'CFDs', 'Options', 'Bonds', 'Crypto', 'Funds', 'Other'] as const;
export type AssetClass = typeof assetClasses[number];

export const METRICS_PROFILE_LIMIT = 30;
export const METRIC_COLUMN_LIMIT = 8;
export const COMPANY_PROFILE_TABS = ['History', 'No. of Funds', 'Partnerships'] as const;
export type CompanyProfileTab = typeof COMPANY_PROFILE_TABS[number];
export type MetricsCompanyProfile = { visible: boolean; tabs: readonly CompanyProfileTab[] };
export const DEFAULT_COMPANY_PROFILE: MetricsCompanyProfile = { visible: true, tabs: COMPANY_PROFILE_TABS };

export function validMetricsCompanyProfile(value: unknown): value is MetricsCompanyProfile {
  if (!value || typeof value !== 'object') return false;
  const { visible, tabs } = value as MetricsCompanyProfile;
  return typeof visible === 'boolean' && Array.isArray(tabs) && tabs.length <= COMPANY_PROFILE_TABS.length &&
    tabs.every(tab => COMPANY_PROFILE_TABS.includes(tab)) && new Set(tabs).size === tabs.length;
}

export const METRIC_RESULT_TABLES = ['Quarterly results', 'Annual results'] as const;
export type MetricResultTable = typeof METRIC_RESULT_TABLES[number];
export type MetricsPanelItem = MetricResultTable | 'metrics';
export type MetricsPanelLayout = MetricsPanelItem[][];
export type MetricsPanelPlacement = 'above' | 'below' | 'left' | 'right';
export const DEFAULT_METRICS_PANEL_LAYOUT: MetricsPanelLayout = [['Quarterly results'], ['Annual results'], ['metrics']];

export function moveResultTable(rows: MetricsPanelLayout, table: MetricResultTable, target: MetricsPanelItem, placement: MetricsPanelPlacement) {
  if (table === target || target === 'metrics' && (placement === 'left' || placement === 'right')) return rows;
  const next = rows.map(row => row.filter(item => item !== table)).filter(row => row.length > 0);
  const targetRow = next.findIndex(row => row.includes(target));
  if (targetRow < 0) return rows;
  const row = next[targetRow];
  if (placement === 'left' || placement === 'right') row.splice(row.indexOf(target) + Number(placement === 'right'), 0, table);
  else next.splice(targetRow + Number(placement === 'below'), 0, [table]);
  return next;
}

function validMetricsPanelLayout(rows: MetricsPanelLayout) {
  if (!Array.isArray(rows) || !rows.every(row => Array.isArray(row) && row.length > 0 && row.length <= 2 &&
    row.every(item => isMetricResultTable(item) || item === 'metrics' && row.length === 1))) return false;
  const items = rows.flat();
  return items.length === 3 && new Set(items).size === 3;
}

export function isMetricResultTable(label: string): label is MetricResultTable {
  return METRIC_RESULT_TABLES.some(table => table === label);
}
export const METRIC_COLUMN_ROW_LIMIT = 60;
export const METRICS_PROFILE_NAME_LIMIT = 80;
export type MetricDividerStyle = { orientation: 'horizontal' | 'vertical'; length: number; unit?: 'px'; thickness?: number; offset?: number };
export type MetricsSplitSide = 'above' | 'below';
export const METRICS_SPLIT_SIDES = ['above', 'below'] as const;

export function metricsBoundaryId(preferences: MetricsPreferences, side: MetricsSplitSide) {
  const saved = preferences.metricBoundarySeparators?.[side];
  return saved === undefined ? 'separator:results-' + side : saved;
}
export type MetricsPreferences = {
  hiddenFundamentals?: string[];
  metricsAnnual?: boolean;
  metricsResultTables?: MetricResultTable[];
  closedMetricGroups?: string[];
  metricLayout?: string[][];
  metricResultSeparators?: string[];
  metricsPanelLayout?: MetricsPanelLayout;
  metricBoundarySeparators?: Partial<Record<MetricsSplitSide, string | null>>;
  metricsResultHeights?: Partial<Record<MetricsSplitSide, number>>;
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

export function activeMetricResultTables(preferences: MetricsPreferences): readonly MetricResultTable[] {
  if (preferences.metricsResultTables) return preferences.metricsResultTables;
  if (preferences.hiddenFundamentals?.some(label => label === 'Quarterly results' || label === 'Resultados trimestrais')) return [];
  return [preferences.metricsAnnual ? 'Annual results' : 'Quarterly results'];
}

export function canCreateMetricsProfile(name: string, profiles: readonly MetricsProfile[]) {
  const key = name.trim().toLowerCase();
  return !!key && key !== 'default' && name.trim().length <= METRICS_PROFILE_NAME_LIMIT &&
    profiles.length < METRICS_PROFILE_LIMIT && !profiles.some(profile => profile.name.trim().toLowerCase() === key);
}

export function validMetricsPreferences(preferences: MetricsPreferences) {
  const { closedMetricGroups, hiddenFundamentals, metricsAnnual, metricsResultTables, metricLayout, metricResultSeparators, metricsPanelLayout, metricDividerStyles, metricsResultHeights, metricBoundarySeparators } = preferences;
  return (closedMetricGroups === undefined || Array.isArray(closedMetricGroups) && closedMetricGroups.length <= metricSections.length + 2 &&
      closedMetricGroups.every(group => typeof group === 'string')) &&
    (hiddenFundamentals === undefined || Array.isArray(hiddenFundamentals) && hiddenFundamentals.length <= 30 &&
      hiddenFundamentals.every(label => typeof label === 'string' && label.length <= 80)) &&
    (metricLayout === undefined || Array.isArray(metricLayout) && metricLayout.length >= 2 && metricLayout.length <= METRIC_COLUMN_LIMIT &&
      metricLayout.every(column => Array.isArray(column) && column.length <= METRIC_COLUMN_ROW_LIMIT &&
        column.every(label => typeof label === 'string' && label.length <= 80)) &&
      new Set(metricLayout.flat()).size === metricLayout.flat().length) &&
    (metricsPanelLayout === undefined || validMetricsPanelLayout(metricsPanelLayout)) &&
    (metricsResultHeights === undefined || !!metricsResultHeights && typeof metricsResultHeights === 'object' && !Array.isArray(metricsResultHeights) &&
      Object.entries(metricsResultHeights).every(([side, height]) => (side === 'above' || side === 'below') && Number.isSafeInteger(height) && height >= 0)) &&
    (metricResultSeparators === undefined || Array.isArray(metricResultSeparators) &&
      metricResultSeparators.length <= METRIC_COLUMN_ROW_LIMIT &&
      metricResultSeparators.every(id => typeof id === 'string' && id.startsWith('separator:') && id.length <= 80 &&
        !metricLayout?.some(column => column.includes(id))) &&
      new Set(metricResultSeparators).size === metricResultSeparators.length) &&
    (metricBoundarySeparators === undefined || !!metricBoundarySeparators && typeof metricBoundarySeparators === 'object' && !Array.isArray(metricBoundarySeparators) &&
      Object.entries(metricBoundarySeparators).every(([side, id]) => (side === 'above' || side === 'below') &&
        (id === null || typeof id === 'string' && id.startsWith('separator:') && id.length <= 80 &&
          !metricLayout?.some(column => column.includes(id)) && !metricResultSeparators?.includes(id) &&
          id !== metricsBoundaryId(preferences, side === 'above' ? 'below' : 'above')))) &&
    (metricDividerStyles === undefined || metricDividerStyles && typeof metricDividerStyles === 'object' && !Array.isArray(metricDividerStyles) &&
      Object.entries(metricDividerStyles).every(([id, style]) => id.startsWith('separator:') &&
        (metricLayout?.some(column => column.includes(id)) || metricResultSeparators?.includes(id) ||
          METRICS_SPLIT_SIDES.some(side => metricsBoundaryId(preferences, side) === id)) &&
        style && (style.orientation === 'horizontal' || style.orientation === 'vertical') &&
        (style.unit === undefined || style.unit === 'px') && Number.isSafeInteger(style.length) && style.length >= 10 &&
        (style.offset === undefined || Number.isSafeInteger(style.offset)) &&
        (style.thickness === undefined || Number.isInteger(style.thickness) && style.thickness >= 1 && style.thickness <= 8))) &&
    (metricsAnnual === undefined || typeof metricsAnnual === 'boolean') &&
    (metricsResultTables === undefined || Array.isArray(metricsResultTables) &&
      metricsResultTables.length <= METRIC_RESULT_TABLES.length && metricsResultTables.every(isMetricResultTable) &&
      new Set(metricsResultTables).size === metricsResultTables.length);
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
