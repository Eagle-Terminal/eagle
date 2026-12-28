import { useId, useMemo, useRef, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { searchAssets, type SearchAsset } from '../assetSearch.ts';

import { meter } from '../eagleTimings.ts';
import { useSearchHead } from './symbolPrefetch.ts';
import type { HistoryInterval } from './historyUniverse.ts';

const MAX_RESULTS = 30;

export type ChartSearchSymbol = SearchAsset;

export function ChartSymbolSearch({ anchor, query, setQuery, symbols, selectSymbol, onClose, current, interval }: {
  current?: string;
  interval?: HistoryInterval;
  anchor: HTMLElement;
  query: string;
  setQuery: (query: string) => void;
  symbols: readonly SearchAsset[];
  selectSymbol: (symbol: string) => void;
  onClose: () => void;
}) {
  const resultsId = useId();
  const list = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(0);
  const results = useMemo(() => searchAssets(symbols, query, MAX_RESULTS), [query, symbols]);
  const active = Math.min(cursor, results.length - 1);

  useSearchHead(query, results[active]?.ticker, current, interval);

  function choose(ticker: string) {
    if (ticker !== current) meter?.begin('search', ticker);
    selectSymbol(ticker);
    onClose();
  }

  function moveCursor(delta: number) {
    const next = Math.max(0, Math.min(results.length - 1, active + delta));
    setCursor(next);
    list.current?.querySelectorAll('button')[next]?.scrollIntoView?.({ block: 'nearest' });
  }

  return <ActionMenu anchor={anchor} dialog label="Search symbol" onClose={onClose}
    pinnedHeader={<div className="chart-search-row">
      <input type="text" role="combobox" autoComplete="off" spellCheck={false} aria-label="Symbol" placeholder="Symbol"
        aria-expanded={results.length > 0} aria-autocomplete="list" aria-controls={results.length ? resultsId : undefined}
        aria-activedescendant={active >= 0 ? `${resultsId}-${active}` : undefined}
        size={Math.min(26, Math.max(8, query.length + 2))}
        value={query} onChange={event => { setCursor(0); setQuery(event.target.value); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' && active >= 0) {
            event.preventDefault();
            choose(results[active].ticker);
          } else if (results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            moveCursor(event.key === 'ArrowDown' ? 1 : -1);
          }
        }} />
    </div>}>
    {results.length > 0
      ? <div ref={list} id={resultsId} className="chart-search-results asset-search-results" role="listbox" aria-label="Symbol results">
          {results.map((item, index) => <button type="button" role="option" tabIndex={-1}
            id={`${resultsId}-${index}`} key={item.ticker} aria-selected={index === active}
            onMouseDown={event => event.preventDefault()} onMouseEnter={() => setCursor(index)} onClick={() => choose(item.ticker)}>
            <strong>{item.ticker}</strong><span title={item.name}>{item.name ?? item.theme ?? ''}</span>
          </button>)}
        </div>
      : query.trim() && <p className="chart-search-empty" role="status">No results.</p>}
  </ActionMenu>;
}
