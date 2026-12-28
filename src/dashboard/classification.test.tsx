// A classificação do universo chegando ao Markets: de onde os painéis leem, o que o workspace
// guarda, e o clique na célula que abre as empresas daquele nível.
import { cleanup, click, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { companyGroupSymbols, DEFAULT_MARKET, marketCompanies, restoreWatchColumns } from './marketData.ts';
import type { CompanyData, CompanyGroupColumn, MarketData, WatchColumn } from './marketData.ts';
import { mergeClassification } from './useUniverseClassification.ts';
import { WatchlistTable } from './WatchlistTable.tsx';

afterEach(cleanup);

const directory: Record<string, CompanyData> = {
  NVDA: { sector: 'Information Technology', industryGroup: 'Semiconductors & Semiconductor Equipment',
    industry: 'Semiconductors & Semiconductor Equipment', subIndustry: 'Semiconductors' },
  AMD: { sector: 'Information Technology', industryGroup: 'Semiconductors & Semiconductor Equipment',
    industry: 'Semiconductors & Semiconductor Equipment', subIndustry: 'Semiconductors' },
  MSFT: { sector: 'Information Technology', industry: 'Software', subIndustry: 'Systems Software' },
  XOM: { sector: 'Energy', industry: 'Oil, Gas & Consumable Fuels', subIndustry: 'Integrated Oil & Gas' },
};
const columns: WatchColumn[] = [{ id: 'Ticker' }, { id: 'Sector' }, { id: 'Industry' }, { id: 'Sub-Industry' }];

/** O que useUniverseClassification entrega aos painéis. */
function market(extra: Partial<MarketData> = {}): MarketData {
  const data = { ...DEFAULT_MARKET, ...extra } as MarketData;
  return { ...data, resolvedCompanies: mergeClassification(directory, data.companies) };
}

it('reads the directory for every account and lets the account cover it field by field', () => {
  const own = { NVDA: { subIndustry: 'Minha subindústria', theme: 'IA' } } as Record<string, CompanyData>;
  const data = market({ companies: own });
  assert.equal(marketCompanies(data).MSFT?.industry, 'Software');
  // a conta vence campo por campo: a subindústria dela, e o resto do diretório continua
  assert.deepEqual(marketCompanies(data).NVDA, { sector: 'Information Technology',
    industryGroup: 'Semiconductors & Semiconductor Equipment', industry: 'Semiconductors & Semiconductor Equipment',
    subIndustry: 'Minha subindústria', theme: 'IA' });
  // sem diretório nenhum, o painel vê o que a conta importou
  assert.equal(marketCompanies({ ...DEFAULT_MARKET, companies: own } as MarketData).NVDA?.theme, 'IA');
  assert.deepEqual(marketCompanies({ ...DEFAULT_MARKET } as MarketData), {});
  // `resolvedCompanies` é montado por useUniverseClassification e não entra no workspace salvo
  assert.equal(Object.hasOwn(DEFAULT_MARKET, 'resolvedCompanies'), false);
});

it('keeps the taxonomy columns on the saved watchlist, and still drops Theme with no data', () => {
  const lists = [{ ...DEFAULT_MARKET.lists[0], columns: [...columns, { id: 'Theme' as const }] }];
  // o carregamento acontece antes do diretório chegar: nenhuma coluna da taxonomia pode sumir
  const restored = restoreWatchColumns({ ...DEFAULT_MARKET, lists } as MarketData);
  assert.deepEqual(restored.lists[0].columns?.map(column => column.id), ['Ticker', 'Sector', 'Industry', 'Sub-Industry']);
  const withTheme = restoreWatchColumns(market({ lists, companies: { NVDA: { theme: 'IA' } } }));
  assert.deepEqual(withTheme.lists[0].columns?.map(column => column.id), ['Ticker', 'Sector', 'Industry', 'Sub-Industry', 'Theme']);
});

it('lists the members of a sub-industry, the largest first', () => {
  const data = market({ watchMetrics: { AMD: { MARKET_CAP: 200 }, NVDA: { MARKET_CAP: 3000 } } });
  assert.deepEqual(companyGroupSymbols(data, 'Sub-Industry', 'Semiconductors'), ['NVDA', 'AMD']);
  assert.deepEqual(companyGroupSymbols(data, 'Industry', 'Software'), ['MSFT']);
  assert.deepEqual(companyGroupSymbols(data, 'Sector', 'Energy'), ['XOM']);
  assert.deepEqual(companyGroupSymbols(data, 'Sub-Industry', 'Nada'), []);
});

it('turns the sector, industry and sub-industry cells into the link that opens the group', async () => {
  const opened: [CompanyGroupColumn, string][] = [];
  const data = market();
  const list = { ...DEFAULT_MARKET.lists[0], columns };
  await render(<WatchlistTable list={list} data={data} symbols={['NVDA']} pinned={new Set()} historical={false}
    selected="NVDA" selectSymbol={() => {}} update={async () => true} apply={async () => true} rowDragEnabled={false}
    emptyMessage="" showCompare={false} onCompare={() => {}}
    openGroup={(column, label) => { opened.push([column, label]); }} />);
  const links = [...document.querySelectorAll<HTMLButtonElement>('.market-group-link')];
  assert.deepEqual(links.map(link => link.textContent),
    ['Information Technology', 'Semiconductors & Semiconductor Equipment', 'Semiconductors']);
  for (const link of links) await click(link);
  assert.deepEqual(opened, [
    ['Sector', 'Information Technology'],
    ['Industry', 'Semiconductors & Semiconductor Equipment'],
    ['Sub-Industry', 'Semiconductors'],
  ]);
});
