import { hasWatchScreenRules, watchSourceKey, watchSymbolsFor } from './marketData.ts';
import type { MarketData, WatchSource } from './marketData.ts';

export type ReportScreen = WatchSource & { name: string };

export function reportScreens(data: MarketData): ReportScreen[] {
  return [
    ...data.folders.flatMap(folder => hasWatchScreenRules(folder.screen) || folder.screen?.source
      ? [{ kind: 'folder' as const, id: folder.id, name: folder.name }] : []),
    ...data.lists.flatMap(list => hasWatchScreenRules(list.screen) || list.screen?.source
      ? [{ kind: 'list' as const, id: list.id, name: list.name }] : []),
  ];
}

export function validReportSelection(value: unknown): value is WatchSource[] {
  return Array.isArray(value) && value.every(source => source && (source.kind === 'list' || source.kind === 'folder') &&
    typeof source.id === 'string' && source.id.length > 0) &&
    new Set(value.map(watchSourceKey)).size === value.length;
}

export function reportResults(data: MarketData, screens: readonly ReportScreen[]) {
  return screens.map(screen => ({ ...screen, count: watchSymbolsFor(data, screen).length }));
}
