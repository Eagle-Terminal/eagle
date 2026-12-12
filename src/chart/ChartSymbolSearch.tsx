import { useMemo } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { normalizeSearch } from '../dashboard/SearchField.tsx';

const MAX_RESULTS = 30;

export type ChartSearchSymbol = { ticker: string; alias?: string; theme?: string };

/** Busca de símbolo do cabeçalho do gráfico: abre uma caixinha estilo Eagle
 * ancorada no pin da lupa; digitar filtra o universo e Enter carrega a escolha. Um ativo cujo ticker ou alias é o texto
 * digitado vem primeiro, antes do limite de resultados (V abre a Visa, não o primeiro ticker que contém V). */
export function ChartSymbolSearch({ anchor, query, setQuery, symbols, selectSymbol, onClose }: {
  anchor: HTMLElement;
  query: string;
  setQuery: (query: string) => void;
  symbols: ChartSearchSymbol[];
  selectSymbol: (symbol: string) => void;
  onClose: () => void;
}) {
  const results = useMemo(() => {
    const filter = normalizeSearch(query);
    if (!filter) return [];
    const exact = (item: ChartSearchSymbol) => normalizeSearch(item.ticker) === filter || !!item.alias && normalizeSearch(item.alias) === filter;
    const found = symbols.filter(item => normalizeSearch([item.ticker, item.alias, item.theme].filter(Boolean).join(' ')).includes(filter));
    return [...found.filter(exact), ...found.filter(item => !exact(item))].slice(0, MAX_RESULTS);
  }, [query, symbols]);

  function choose(ticker: string) { selectSymbol(ticker); onClose(); }

  function moveFocus(list: HTMLElement, from: EventTarget | null, delta: number) {
    const items = [...list.querySelectorAll('button')];
    if (!items.length) return;
    const index = items.findIndex(item => item === from);
    items[index < 0 ? (delta === 1 ? 0 : items.length - 1) : (index + delta + items.length) % items.length]?.focus();
  }

  return <ActionMenu anchor={anchor} dialog alignEnd label="Search symbol" onClose={onClose}
    pinnedHeader={<div className="chart-search-row">
      <input type="search" autoComplete="off" aria-label="Symbol" placeholder="Symbol"
        value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); if (results[0]) choose(results[0].ticker); }
          else if (event.key === 'ArrowDown') {
            const list = event.currentTarget.closest('.action-menu')?.querySelector('.chart-search-results');
            if (list instanceof HTMLElement) { event.preventDefault(); moveFocus(list, null, 1); }
          }
        }} />
    </div>}>
    {query && <div className="chart-search-results" aria-label="Symbol results" onKeyDown={event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        moveFocus(event.currentTarget, event.target, event.key === 'ArrowDown' ? 1 : -1);
      }
    }}>
      {!results.length && <p>No results.</p>}
      {results.map(item => <button type="button" key={item.ticker} onClick={() => choose(item.ticker)}>
        <strong>{item.ticker}</strong><span>{item.theme ?? ''}</span></button>)}
    </div>}
  </ActionMenu>;
}
