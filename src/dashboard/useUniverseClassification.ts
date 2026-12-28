import { useMemo } from 'react';
import { usePanelQuotes } from '../builder/usePanelQuotes.ts';
import type { CompanyData, MarketData } from './marketData.ts';
import type { UniverseDirectory } from '../eagle/universes.ts';

/**
 * A classificação do universo (`/api/metric-inputs?universe=1`) chegando aos painéis do Markets.
 * Até aqui ela só alimentava os universos do Builder, e `companies` — que a Watchlist, o Heat Map,
 * o Industry Ranks, o Stage Analysis e o New Highs & Lows leem — ficava com o que a conta tivesse
 * importado, quase sempre nada. O resultado fica em `resolvedCompanies`, fora do que é salvo: são
 * milhares de símbolos, e o workspace tem cota.
 */
const DIRECTORY = { symbols: [], fields: [], directory: true };

/** O diretório coberto, campo por campo, pelo que a conta importou. */
export function mergeClassification(directory: UniverseDirectory, own?: Record<string, CompanyData>) {
  const companies: Record<string, CompanyData> = {};
  for (const [symbol, row] of Object.entries(directory)) {
    const { sector, industryGroup, industry, subIndustry } = row;
    if (sector || industryGroup || industry || subIndustry) companies[symbol] = { sector, industryGroup, industry, subIndustry };
  }
  for (const [symbol, company] of Object.entries(own ?? {})) companies[symbol] = { ...companies[symbol], ...company };
  return companies;
}

export function useUniverseClassification(data: MarketData, wanted: boolean): MarketData {
  const { data: quotes } = usePanelQuotes(wanted ? DIRECTORY : undefined);
  const directory = quotes?.directory;
  return useMemo(() => directory ? { ...data, resolvedCompanies: mergeClassification(directory, data.companies) } : data,
    [data, directory]);
}
