import { useLayoutEffect, useRef, useState } from 'react';
import type { CompanyData } from './marketData.ts';

export function TickerSuggestions({ value, onChange, symbols, companies, invalid, normalizePaste }: {
  value: string; onChange: (value: string) => void; symbols: readonly string[];
  companies?: Record<string, CompanyData>; invalid: boolean;
  normalizePaste: (text: string) => string;
}) {
  const field = useRef<HTMLInputElement>(null);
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

  function replaceValue(value: string, caret: number) {
    nextCaret.current = caret;
    setCaret(caret);
    onChange(value);
  }

  function choose(symbol: string) {
    const before = prefix.slice(0, prefix.length - token.length);
    const after = value.slice(caret).replace(/^[^,;\s]+/, '');
    const separator = after ? '' : ', ';
    const next = before + symbol + separator;
    replaceValue(next + after, next.length);
  }

  return <div className="market-ticker-input" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <input ref={field} aria-label="Tickers" placeholder="Type or paste tickers" value={value}
      aria-invalid={invalid} onFocus={() => setOpen(true)} onSelect={event => setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
      onPaste={event => {
        const text = event.clipboardData.getData('text/plain');
        const pasted = normalizePaste(text);
        if (pasted === text) return;
        event.preventDefault();
        const { selectionStart, selectionEnd } = event.currentTarget;
        const before = value.slice(0, selectionStart ?? value.length) + pasted;
        setOpen(true);
        replaceValue(before + value.slice(selectionEnd ?? value.length), before.length);
      }} onChange={event => {
        setCaret(event.target.selectionStart ?? event.target.value.length);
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
