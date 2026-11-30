import type { MarketData } from './marketData.ts';

export const METRICS_TEXT_STYLES = {
  standard: 'Standard', compact: 'Compact', large: 'Large', mono: 'Monospace',
} as const;
export const METRICS_PROFILE_LIMIT = 30;
export const METRICS_PROFILE_NAME_LIMIT = 80;
export type MetricsTextStyle = keyof typeof METRICS_TEXT_STYLES;
export type MetricsPreferences = {
  hiddenFundamentals?: string[];
  metricsAnnual?: boolean;
  closedMetricGroups?: string[];
  metricsTextStyle?: MetricsTextStyle;
};
export type MetricsProfile = MetricsPreferences & { id: string; name: string };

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
  const { closedMetricGroups, hiddenFundamentals, metricsAnnual, metricsTextStyle } = preferences;
  return (closedMetricGroups === undefined || Array.isArray(closedMetricGroups) && closedMetricGroups.length <= 5 &&
      closedMetricGroups.every(group => typeof group === 'string')) &&
    (hiddenFundamentals === undefined || Array.isArray(hiddenFundamentals) && hiddenFundamentals.length <= 30 &&
      hiddenFundamentals.every(label => typeof label === 'string' && label.length <= 80)) &&
    (metricsAnnual === undefined || typeof metricsAnnual === 'boolean') &&
    (metricsTextStyle === undefined || typeof metricsTextStyle === 'string' && Object.hasOwn(METRICS_TEXT_STYLES, metricsTextStyle));
}

export function validMetricsProfiles(profiles: MetricsProfile[] | undefined, activeId: string | undefined) {
  if (profiles === undefined) return activeId === undefined;
  if (!Array.isArray(profiles) || profiles.length > METRICS_PROFILE_LIMIT ||
    !profiles.every(profile => profile && typeof profile.id === 'string' && !!profile.id && profile.id.length <= 80 &&
      typeof profile.name === 'string' && canCreateMetricsProfile(profile.name, []) && validMetricsPreferences(profile))) return false;
  return new Set(profiles.map(profile => profile.id)).size === profiles.length &&
    new Set(profiles.map(profile => profile.name.trim().toLowerCase())).size === profiles.length &&
    (activeId === undefined || profiles.some(profile => profile.id === activeId));
}
