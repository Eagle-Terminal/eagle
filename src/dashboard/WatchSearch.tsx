import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { SearchField } from './SearchField.tsx';

export type WatchSearchResult = { key: string; title: string; detail: string; choose: () => void };

export function WatchSearch({ label, value, onChange, results, filters, children, placeholder = 'Search' }: {
  label: string; placeholder?: string; value: string; onChange: (value: string) => void;
  /** A function is only called while the results are open. */
  results: WatchSearchResult[] | (() => WatchSearchResult[]); filters?: ReactNode; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const resultsBox = useRef<HTMLDivElement>(null);
  const found = open ? typeof results === 'function' ? results() : results : [];

  return <div className="market-search" onBlur={event => {
    if (event.relatedTarget !== search.current && !resultsBox.current?.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      search.current?.focus();
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = [...resultsBox.current?.querySelectorAll('button') ?? []];
      if (!items.length) return;
      event.preventDefault();
      const index = items.findIndex(item => item === event.target);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      items[index < 0 ? (delta === 1 ? 0 : items.length - 1) : (index + delta + items.length) % items.length]?.focus();
    }
  }}>
    <SearchField inputRef={search} label={label} placeholder={placeholder} value={value} onFocus={() => setOpen(true)}
      onChange={next => { onChange(next); setOpen(true); }}>{children}</SearchField>
    {open && <div ref={resultsBox} className="market-search-results" aria-label={`Results for ${label.toLowerCase()}`}>
      {filters}
      {!found.length && <p>No results.</p>}
      {found.slice(0, 30).map(result => <button type="button" key={result.key} onClick={() => {
        result.choose();
        setOpen(false);
      }}><strong>{result.title}</strong><span>{result.detail}</span></button>)}
    </div>}
  </div>;
}
