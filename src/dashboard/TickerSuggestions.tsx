import { useLayoutEffect, useRef, useState } from 'react';
import type { CompanyData } from './marketData.ts';

export function TickerSuggestions({ value, onChange, symbols, companies, invalid }: {
  value: string; onChange: (value: string) => void; symbols: readonly string[];
  companies?: Record<string, CompanyData>; invalid: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState(value.length);
  const [open, setOpen] = useState(true);
  const prefix = value.slice(0, caret);
  const token = prefix.match(/[^,;\s]+$/)?.[0] ?? '';
  const query = token.toUpperCase();
  const results = open && query ? symbols.filter(symbol => symbol.startsWith(query)).slice(0, 12) : [];

  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [value]);

  function choose(symbol: string) {
    const before = prefix.slice(0, prefix.length - token.length);
    const after = value.slice(caret).replace(/^[^,;\s]+/, '');
    const separator = after ? '' : ', ';
    const next = before + symbol + separator;
    nextCaret.current = next.length;
    setCaret(next.length);
    onChange(next + after);
  }

  return <div className="market-ticker-input" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <textarea ref={field} autoFocus aria-label="Tickers" placeholder="Type or paste tickers from Share" value={value}
      aria-invalid={invalid} onFocus={() => setOpen(true)} onSelect={event => setCaret(event.currentTarget.selectionStart)}
      onChange={event => {
        setCaret(event.target.selectionStart);
        setOpen(true);
        onChange(event.target.value);
      }} onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false);
      }} />
    {results.length > 0 && <div className="market-search-results market-ticker-suggestions" role="group" aria-label="Ticker suggestions">
      {results.map(symbol => <button type="button" key={symbol} onClick={() => choose(symbol)}>
        <strong>{symbol}</strong><span>{companies?.[symbol]?.theme ?? ''}</span>
      </button>)}
    </div>}
  </div>;
}
