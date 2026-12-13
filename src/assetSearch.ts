import { normalizeSearch } from './dashboard/SearchField.tsx';

export type SearchAsset = { ticker: string; alias?: string; name?: string; theme?: string };

export function searchAssets(assets: readonly SearchAsset[], query: string, limit: number): SearchAsset[] {
  const filter = normalizeSearch(query);
  if (!filter) return [];
  const exact: SearchAsset[] = [];
  const prefixes: SearchAsset[] = [];
  const partial: SearchAsset[] = [];
  const names: SearchAsset[] = [];
  for (const asset of assets) {
    const ticker = normalizeSearch(asset.ticker);
    const alias = normalizeSearch(asset.alias ?? '');
    if (ticker === filter || alias === filter) exact.push(asset);
    else if (ticker.startsWith(filter) || alias.startsWith(filter)) prefixes.push(asset);
    else if (ticker.includes(filter) || alias.includes(filter)) partial.push(asset);
    else if ([asset.name, asset.theme].some(value => value && normalizeSearch(value).includes(filter))) names.push(asset);
  }
  return [...exact, ...prefixes, ...partial, ...names].slice(0, limit);
}
